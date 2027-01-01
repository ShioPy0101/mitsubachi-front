# MP3 encoder notices

Mitsubachi uses [LAME 3.100](https://lame.sourceforge.io/) via `@mediabunny/mp3-encoder` 1.66.5.

- [Mediabunny MP3 encoder source and exact build instructions](https://github.com/Vanilagy/mediabunny/tree/52ca0157194bad6ae3f2a4238cf7cffaa7b8449a/packages/mp3-encoder)
- [LAME 3.100 source archive](https://sourceforge.net/projects/lame/files/lame/3.100/lame-3.100.tar.gz/download)
- [MPL-2.0](MPL-2.0.txt), [LGPL](LGPL.txt), [LAME license notice](LAME-NOTICE.txt)

The upstream package identifies its build as using unmodified LAME 3.100, Emscripten 4.0.21, and its own `src/lame-bridge.c`. The source and instructions above describe how to rebuild the WASM with a modified LAME library.
