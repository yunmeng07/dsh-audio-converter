# Test fixtures

- `test.mg3d` and `test.xm` are small format fixtures from
  [`GorhamChan/libparakeet`](https://github.com/GorhamChan/libparakeet)
  (`fixture/test.mg3d`, `fixture/test.xm`), used under that project's MIT
  licence. They contain synthetic audio used to verify Migu keyless recovery
  and Xiami `.xm` decryption.
- The JOOX `E!04` fixture is embedded in `test/extra-formats.test.mjs` as
  base64 and comes from
  [`joox-crypto`](https://github.com/unlock-music/joox-crypto) (archive:
  `showhwa/UnlockMusicProject_Archive`, `tmp/joox-crypto`); it decrypts to the
  text `Hello World`.

These fixtures are not included in the release archive.
