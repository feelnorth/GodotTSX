"use strict";
// 实际公开 API 的非计时内容/类型回归。原生探针另与精确旧解码逐项差分。
function createV8StringInputSource() {
  return String.raw`
function runStringInputValidation() {
  const {GodotDictionary, PackedStringArray} = require("./jsbradge/godot-native-containers.js");
  const cases = [
    ['', true], ['arbitrary-key-37', true], ['caf\u00e9\u00ff', true],
    ['\u4e2d\u6587', true], ['\ud83d\ude80', true], ['x\ufeffy', true],
    ['a'.repeat(255), true], ['b'.repeat(256), true], ['c'.repeat(257), false],
    ['long'.repeat(1024), false], ['\u4e2d'.repeat(256), true],
    ['a'.repeat(254) + '\ud83d\ude80', true], ['a'.repeat(255) + '\ud83d\ude80', false],
    ['\0abc', false], ['ab\0cd', false], ['ab\0', false],
    ['\ufeffabc', false], ['\ufffeabc', false], ['\ufeff\ufeffabc', false],
    ['\ud800', false], ['\udc00', false], ['\ud800x', false],
    ['\ud800\ud800\udc00', false], ['\ud800\udc00\udc00', false],
    ['x'.repeat(255) + '\ud800', false],
    [('prefix-' + 'q'.repeat(80)).slice(7), true],
    [Array.from({length:40}, (_, i) => String.fromCharCode(128+i)).join(''), true]
  ];
  // Reproduce the existing public decoding contract, not the speed classifier.
  const expectedValue = source => {
    let text = source.startsWith('\ufeff') ? source.slice(1) : source;
    const nul = text.indexOf('\0');
    if (nul >= 0) text = text.slice(0, nul);
    let result = '';
    for (let i=0; i<text.length; ++i) {
      const c=text.charCodeAt(i);
      if (c>=0xd800 && c<=0xdbff) {
        const trail=text.charCodeAt(i+1);
        if (trail>=0xdc00 && trail<=0xdfff) result+=text[i]+text[++i];
        else result+='\ufffd';
      } else if (c>=0xdc00 && c<=0xdfff) result+='\ufffd';
      else result+=text[i];
    }
    return result;
  };
  const label = new sdk.Label(), dictionary = new GodotDictionary(), packed = new PackedStringArray();
  let checked=0, eligible=0;
  const ensure=(value,where)=>{if(!value)throw Error('string-input '+checked+' '+where);};
  try {
    for(const [input, direct] of cases) {
      const expected=expectedValue(input);
      label.setText2(input);
      ensure(label.getText2()===expected,'String method');
      dictionary.set(input,input);
      ensure(dictionary.get(input)===expected,'Variant key/value');
      ensure(dictionary.erase(input)===true,'Variant key erase');
      packed.push(input);
      ensure(packed.get(0)===expected,'PackedStringArray push');
      packed.set(0,input);
      ensure(packed.get(0)===expected,'PackedStringArray set');
      packed.clear();
      ++checked;
      if(direct)++eligible;
    }
    return {ok:true,cases:checked,eligibleCases:eligible,inputsPerCase:7,methodCases:checked,
      dictionaryCases:checked,packedCases:checked,timingCollected:false};
  } finally {
    packed.dispose(); dictionary.dispose(); label.free();
  }
}
`;
}
module.exports = {createV8StringInputSource};
