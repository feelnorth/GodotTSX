"use strict";

const UTF8_BOM = "\uFEFF";

function withUtf8Bom(content) {
  const text = String(content);
  return text.startsWith(UTF8_BOM) ? text : `${UTF8_BOM}${text}`;
}

module.exports = {
  UTF8_BOM,
  withUtf8Bom,
};
