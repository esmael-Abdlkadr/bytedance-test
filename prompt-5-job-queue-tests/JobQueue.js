const EventEmitter = require('events');

class JobQueue extends EventEmitter {
  constructor(options = {}) {
    super();
    this.concurrency = options.concurrency || 3;
    this.maxRetries = options.maxRetries || 3;
    this.retryDelay = options.retryDelay || 1000;
    this.jobTimeout = options.jobTimeout || 30000;
    
    this.queue = [];
    this.processing = new Map();
    this.deadLetter = [];
    this.paused = false;
    this.shuttingDown = false;
  }

  add(job, options = {}) {
    if (this.shuttingDown) {
      throw new Error('Queue is shutting down');
    }
    
    const jobEntry = {
      id: job.id || `job_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      data: job.data,
      handler: job.handler,
      priority: options.priority || 0,
      attempts: 0,
      maxRetries: options.maxRetries ?? this.maxRetries,
      timeout: options.timeout ?? this.jobTimeout,
      createdAt: Date.now(),
    };
    
    const insertIndex = this.queue.findIndex(j => j.priority < jobEntry.priority);
    if (insertIndex === -1) {
      this.queue.push(jobEntry);
    } else {
      this.queue.splice(insertIndex, 0, jobEntry);
    }
    
    this.emit('job:added', { id: jobEntry.id });
    this._processNext();
    
    return jobEntry.id;
  }

  async _processNext() {
    if (this.paused || this.shuttingDown) return;
    if (this.processing.size >= this.concurrency) return;
    if (this.queue.length === 0) return;
    
    const job = this.queue.shift();
    this.processing.set(job.id, job);
    this.emit('job:start', { id: job.id, attempt: job.attempts + 1 });
    
    try {
      const result = await this._executeWithTimeout(job);
      this.processing.delete(job.id);
      this.emit('job:complete', { id: job.id, result });
    } catch (error) {
      this.processing.delete(job.id);
      job.attempts++;
      
      if (job.attempts >= job.maxRetries) {
        this.deadLetter.push({ ...job, error: error.message });
        this.emit('job:failed', { id: job.id, error: error.message, attempts: job.attempts });
      } else {
        const delay = this.retryDelay * Math.pow(2, job.attempts - 1);
        this.emit('job:retry', { id: job.id, attempt: job.attempts, delay });
        setTimeout(() => {
          if (!this.shuttingDown) {
            this.queue.unshift(job);
            this._processNext();
          }
        }, delay);
      }
    }
    
    this._processNext();
  }

  async _executeWithTimeout(job) {
    return new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        reject(new Error('Job timeout'));
      }, job.timeout);
      
      Promise.resolve(job.handler(job.data))
        .then(result => {
          clearTimeout(timeoutId);
          resolve(result);
        })
        .catch(err => {
          clearTimeout(timeoutId);
          reject(err);
        });
    });
  }

  pause() {
    this.paused = true;
    this.emit('queue:paused');
  }

  resume() {
    this.paused = false;
    this.emit('queue:resumed');
    this._processNext();
  }

  async shutdown(timeout = 5000) {
    this.shuttingDown = true;
    this.emit('queue:shutdown');
    
    if (this.processing.size === 0) {
      return { completed: true, pending: this.queue.length };
    }
    
    return new Promise((resolve) => {
      const checkInterval = setInterval(() => {
        if (this.processing.size === 0) {
          clearInterval(checkInterval);
          resolve({ completed: true, pending: this.queue.length });
        }
      }, 100);
      
      setTimeout(() => {
        clearInterval(checkInterval);
        resolve({ completed: false, pending: this.queue.length, processing: this.processing.size });
      }, timeout);
    });
  }

  getStats() {
    return {
      queued: this.queue.length,
      processing: this.processing.size,
      deadLetter: this.deadLetter.length,
      paused: this.paused,
    };
  }

  getDeadLetterQueue() {
    return [...this.deadLetter];
  }

  clearDeadLetter() {
    const count = this.deadLetter.length;
    this.deadLetter = [];
    return count;
  }
}

module.exports = JobQueue;
