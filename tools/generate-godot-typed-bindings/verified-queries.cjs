"use strict";

const evidence = require("./fast-api-evidence.json");
const identifier = /^[A-Za-z_]\w*$/;
const scalars = { bool: ["bool"], int32: ["int", "int32_t"], uint32: ["unsigned int", "uint32_t"] };

function validEvidence(row, blobs) {
  function source(site) {
    return Array.isArray(site) && site.length === 2 && Object.hasOwn(blobs, site[0]) &&
      /^[a-f0-9]{40}$/.test(blobs[site[0]]) && Number.isSafeInteger(site[1]) && site[1] > 0;
  }
  return identifier.test(row.owner) && identifier.test(row.method) && Object.hasOwn(scalars, row.result) &&
    Number.isSafeInteger(row.hash) && row.hash > 0 && row.hash <= 0xffffffff &&
    Array.isArray(row.fields) && row.fields.length > 0 &&
    row.returnExpression === row.fields.map(field => field[0]).join(".") &&
    row.fields.every(([field, type, file, line], i) => identifier.test(field) && source([file, line]) &&
      (i === row.fields.length - 1 ? scalars[row.result].includes(type) : identifier.test(type))) &&
    Array.isArray(row.ancestors) && row.ancestors[0] === row.owner &&
    new Set(row.ancestors).size === row.ancestors.length &&
    [row.declaration, row.implementation, row.binding].every(source);
}

function matchingSignature(row, method) {
  const result = method.return_value || { type: method.returnType, meta: method.returnMeta };
  return row.method === method.name && row.hash === method.hash &&
    (method.is_const ?? method.isConst) === true && (method.is_static ?? method.isStatic) === false &&
    (method.is_virtual ?? method.isVirtual) === false && (method.is_vararg ?? method.isVararg) === false &&
    (method.arguments || []).length === 0 &&
    (result.type === "bool" ? row.result === "bool" : result.type === "int" && row.result === result.meta);
}

const byMethod = new Map();
for (const row of evidence.queries) {
  const key = row.owner + "." + row.method;
  if (!validEvidence(row, evidence.blobs) || byMethod.has(key)) throw Error("Invalid scalar query evidence for " + key);
  byMethod.set(key, row);
}

function verifiedQuery(cls, method, parents) {
  const row = byMethod.get(cls.name + "." + method.name);
  if (!row || !matchingSignature(row, method)) return null;
  const chainMatches = row.ancestors.every((name, i) => (parents.get(name) || null) === (row.ancestors[i + 1] || null));
  return chainMatches ? row : null;
}

module.exports = { validEvidence, matchingSignature, verifiedQuery };
