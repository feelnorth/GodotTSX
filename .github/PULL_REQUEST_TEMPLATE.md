## Summary

- What does this pull request change and why?
- Related issue(s): `#`

## Scope Checklist

- [ ] Works on stock Godot 4.6+ via public `GDExtension` (zero engine source modifications)
- [ ] Pure framework layer (zero game-business ad/payment/login coupling)
- [ ] No large prebuilt binaries (`.dll`, `.so`, `.lib`, `.zip`) committed to Git
- [ ] Updated bilingual docs (`doc/en/` & `doc/zhcn/`) if CLI flags or public APIs changed

## Verification

- [ ] `npm run check && npm run build`
- [ ] Cross-platform regression tests (`npm run test:source-chinese-readability`, `npm run test:release-resource-purity`, `npm run test:zero-constraint-optimizations`, etc.)
- [ ] Additional targeted tests run (list below):

```text
# Paste key test commands / results here
```
