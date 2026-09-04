"use strict";

const PROCESS_RATIO_COUNT = 5;
const BOOTSTRAP_SEED = 0x5eedc0de;
const BOOTSTRAP_RESAMPLES = 20000;
const BOOTSTRAP_CONFIDENCE = 0.95;
const bootstrapCache = new Map();

function geometricMean(values) {
  assertPositiveFiniteValues(values);
  return Math.exp(values.reduce((sum, value) => sum + Math.log(value), 0) / values.length);
}

function oneSidedQuantile(values, confidence) {
  assertPositiveFiniteValues(values);
  if (typeof confidence !== "number" || !Number.isFinite(confidence) || confidence <= 0 || confidence > 1) {
    throw new TypeError("confidence must be in (0, 1]");
  }
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(confidence * sorted.length) - 1));
  return sorted[index];
}

function bootstrapGeometricMeanUpperBound(values, options = {}) {
  assertPositiveFiniteValues(values);
  const seed = normalizeUint32(options.seed ?? BOOTSTRAP_SEED, "bootstrap seed");
  const resamples = options.resamples ?? BOOTSTRAP_RESAMPLES;
  const confidence = options.confidence ?? BOOTSTRAP_CONFIDENCE;
  if (!Number.isSafeInteger(resamples) || resamples <= 0) {
    throw new TypeError("bootstrap resamples must be a positive safe integer");
  }
  if (typeof confidence !== "number" || !Number.isFinite(confidence) || confidence <= 0 || confidence > 1) {
    throw new TypeError("bootstrap confidence must be in (0, 1]");
  }
  const cacheKey = `${seed}:${resamples}:${confidence}:${values.join(",")}`;
  const cached = bootstrapCache.get(cacheKey);
  if (cached) return { ...cached };
  const quantileIndex = Math.min(resamples - 1, Math.max(0, Math.ceil(confidence * resamples) - 1));
  if (values.every(value => value === values[0])) {
    const identicalResult = Object.freeze({
      method: "fixed-seed-one-sided-bootstrap-geometric-mean-log-domain",
      seed,
      resamples,
      confidence,
      quantileRule: "nearest-rank:ceil(confidence*resamples)-1",
      quantileIndex,
      upperBound: values[0],
    });
    bootstrapCache.set(cacheKey, identicalResult);
    return { ...identicalResult };
  }

  const nextUint32 = createXorShift32(seed);
  const distribution = new Array(resamples);
  for (let resampleIndex = 0; resampleIndex < resamples; resampleIndex += 1) {
    let logSum = 0;
    for (let sampleIndex = 0; sampleIndex < values.length; sampleIndex += 1) {
      logSum += Math.log(values[nextUint32() % values.length]);
    }
    distribution[resampleIndex] = Math.exp(logSum / values.length);
  }
  distribution.sort((left, right) => left - right);
  const result = Object.freeze({
    method: "fixed-seed-one-sided-bootstrap-geometric-mean-log-domain",
    seed,
    resamples,
    confidence,
    quantileRule: "nearest-rank:ceil(confidence*resamples)-1",
    quantileIndex,
    upperBound: distribution[quantileIndex],
  });
  bootstrapCache.set(cacheKey, result);
  return { ...result };
}

function bootstrapGeometricMeanInterval(values, options = {}) {
  assertPositiveFiniteValues(values);
  const confidence = options.confidence ?? BOOTSTRAP_CONFIDENCE;
  if (typeof confidence !== "number" || !Number.isFinite(confidence) || confidence <= 0 || confidence >= 1) {
    throw new TypeError("confidence must be in (0, 1)");
  }
  const tailConfidence = 1 - (1 - confidence) / 2;
  const upper = bootstrapGeometricMeanUpperBound(values, {
    ...options,
    confidence: tailConfidence,
  });
  const inverseUpper = bootstrapGeometricMeanUpperBound(values.map(value => 1 / value), {
    ...options,
    confidence: tailConfidence,
  });
  return {
    method: "fixed-seed-two-sided-percentile-bootstrap-geometric-mean-log-domain",
    seed: upper.seed,
    resamples: upper.resamples,
    confidence,
    tailConfidence,
    lowerBound: 1 / inverseUpper.upperBound,
    upperBound: upper.upperBound,
  };
}

function oneSidedSignTest(values) {
  assertPositiveFiniteValues(values);
  const trials = values.length;
  const successes = values.filter(value => value <= 1).length;
  let numerator = 0;
  for (let count = successes; count <= trials; count += 1) {
    numerator += binomialCoefficient(trials, count);
  }
  const denominator = 2 ** trials;
  return {
    successes,
    trials,
    nullSuccessProbability: 0.5,
    pValue: numerator / denominator,
    formula: successes === 5 && trials === 5
      ? "P(X >= 5 | X ~ Binomial(5, 0.5)) = 1/32"
      : `P(X >= ${successes} | X ~ Binomial(${trials}, 0.5)) = ${numerator}/${denominator}`,
  };
}

function evaluateProcessRatios(values) {
  const ratios = Array.isArray(values) ? [...values] : [];
  const blockers = [];
  if (ratios.length !== PROCESS_RATIO_COUNT) {
    blockers.push(`process-ratio-count:${ratios.length}-of-${PROCESS_RATIO_COUNT}`);
  }
  ratios.forEach((value, index) => {
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
      blockers.push(`invalid-process-ratio:process-${index + 1}`);
    } else if (value > 1) {
      blockers.push(`process-ratio-exceeds-one:process-${index + 1}`);
    }
  });

  const complete = ratios.length === PROCESS_RATIO_COUNT &&
    ratios.every(value => typeof value === "number" && Number.isFinite(value) && value > 0);
  if (!complete) {
    return {
      processRatiosRaw: ratios,
      allRatiosNotSlower: false,
      geometricMean: null,
      signTest: null,
      bootstrap: null,
      allowed: false,
      blockers,
    };
  }

  const mean = geometricMean(ratios);
  const signTest = oneSidedSignTest(ratios);
  const bootstrap = bootstrapGeometricMeanUpperBound(ratios);
  if (mean > 1) blockers.push(`geometric-mean-exceeds-one:${mean}`);
  if (bootstrap.upperBound > 1) blockers.push(`bootstrap-upper-bound-exceeds-one:${bootstrap.upperBound}`);
  if (signTest.pValue > 0.05) blockers.push(`sign-test-p-value-exceeds-0.05:${signTest.pValue}`);
  return {
    processRatiosRaw: ratios,
    allRatiosNotSlower: ratios.every(value => value <= 1),
    geometricMean: mean,
    signTest,
    bootstrap,
    allowed: blockers.length === 0,
    blockers,
  };
}

function createXorShift32(seed) {
  let state = seed >>> 0;
  return function nextUint32() {
    let value = state;
    value ^= value << 13;
    value ^= value >>> 17;
    value ^= value << 5;
    state = value >>> 0;
    return state;
  };
}

function assertPositiveFiniteValues(values) {
  if (!Array.isArray(values) || values.length === 0 ||
      !values.every(value => typeof value === "number" && Number.isFinite(value) && value > 0)) {
    throw new TypeError("values must be a non-empty array of positive finite numbers");
  }
}

function normalizeUint32(value, label) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) {
    throw new TypeError(`${label} must be an unsigned 32-bit integer`);
  }
  return value >>> 0;
}

function binomialCoefficient(n, k) {
  const count = Math.min(k, n - k);
  let result = 1;
  for (let index = 1; index <= count; index += 1) {
    result = result * (n - count + index) / index;
  }
  return result;
}

module.exports = {
  PROCESS_RATIO_COUNT,
  BOOTSTRAP_SEED,
  BOOTSTRAP_RESAMPLES,
  BOOTSTRAP_CONFIDENCE,
  bootstrapGeometricMeanInterval,
  bootstrapGeometricMeanUpperBound,
  evaluateProcessRatios,
  geometricMean,
  oneSidedQuantile,
  oneSidedSignTest,
};
