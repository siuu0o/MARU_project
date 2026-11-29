# Real MP4 test media

`flower.mp4` is MDN's CC0 example from `mdn/interactive-examples/live-examples/media/cc0-videos`.

- Source: https://github.com/mdn/interactive-examples/tree/main/live-examples/media/cc0-videos
- Download: https://raw.githubusercontent.com/mdn/interactive-examples/main/live-examples/media/cc0-videos/flower.mp4
- SHA-256: `0cd83d944a6ca7822b4a8306cecc60a36e859b041f6702c6a1ad9ead78924451`
- Size: 1,128,375 bytes.

Stored under frontend test assets, not the shared `fixtures/` contract. This avoids relying on a headless browser's optional H.264 *encoder* while testing actual MP4 upload, validation, decoding and VideoTexture playback. Tests use the committed bytes and make no external media requests.
