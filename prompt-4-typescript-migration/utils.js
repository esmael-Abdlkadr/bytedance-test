const EventEmitter = require('events');

function map(arr, fn) {
  const result = [];
  for (let i = 0; i < arr.length; i++) {
    result.push(fn(arr[i], i, arr));
  }
  return result;
}

function filter(arr, predicate) {
  const result = [];
  for (const item of arr) {
    if (predicate(item)) result.push(item);
  }
  return result;
}

function find(arr, predicate) {
  for (const item of arr) {
    if (predicate(item)) return item;
  }
  return undefined;
}

function groupBy(arr, keyFn) {
  const result = {};
  for (const item of arr) {
    const key = keyFn(item);
    if (!result[key]) result[key] = [];
    result[key].push(item);
  }
  return result;
}

function ok(value) {
  return { success: true, value };
}

function err(error) {
  return { success: false, error };
}

function isOk(result) {
  return result.success === true;
}

function unwrap(result) {
  if (result.success) return result.value;
  throw new Error(result.error);
}

async function retry(fn, options = {}) {
  const maxAttempts = options.maxAttempts || 3;
  const delay = options.delay || 1000;
  const backoff = options.backoff || 2;
  
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;
      if (attempt < maxAttempts) {
        await new Promise(r => setTimeout(r, delay * Math.pow(backoff, attempt - 1)));
      }
    }
  }
  throw lastError;
}

async function timeout(promise, ms, message) {
  let timeoutId;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error(message || 'Timeout')), ms);
  });
  
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    clearTimeout(timeoutId);
  }
}

function deepMerge(target, source) {
  if (!source) return target;
  if (!target) return source;
  
  const result = { ...target };
  
  for (const key of Object.keys(source)) {
    const targetVal = target[key];
    const sourceVal = source[key];
    
    if (isPlainObject(targetVal) && isPlainObject(sourceVal)) {
      result[key] = deepMerge(targetVal, sourceVal);
    } else {
      result[key] = sourceVal;
    }
  }
  
  return result;
}

function isPlainObject(val) {
  return val !== null && typeof val === 'object' && val.constructor === Object;
}

class TypedEmitter extends EventEmitter {
  constructor() {
    super();
    this.handlers = new Map();
  }
  
  on(event, handler) {
    super.on(event, handler);
    if (!this.handlers.has(event)) {
      this.handlers.set(event, []);
    }
    this.handlers.get(event).push(handler);
    return this;
  }
  
  emit(event, payload) {
    return super.emit(event, payload);
  }
  
  off(event, handler) {
    super.off(event, handler);
    const handlers = this.handlers.get(event);
    if (handlers) {
      const idx = handlers.indexOf(handler);
      if (idx !== -1) handlers.splice(idx, 1);
    }
    return this;
  }
}

function memoize(fn, keyFn) {
  const cache = new Map();
  
  return function(...args) {
    const key = keyFn ? keyFn(...args) : JSON.stringify(args);
    
    if (cache.has(key)) {
      return cache.get(key);
    }
    
    const result = fn.apply(this, args);
    cache.set(key, result);
    return result;
  };
}

function debounce(fn, wait) {
  let timeoutId = null;
  
  return function(...args) {
    if (timeoutId) clearTimeout(timeoutId);
    
    timeoutId = setTimeout(() => {
      fn.apply(this, args);
      timeoutId = null;
    }, wait);
  };
}

module.exports = {
  map, filter, find, groupBy,
  ok, err, isOk, unwrap,
  retry, timeout,
  deepMerge, isPlainObject,
  TypedEmitter,
  memoize, debounce
};
