# TRI Blockbook compatibility

The workflow checks the parser from [Blockbook PR 1975](https://github.com/trezor/blockbook/pull/1975) against the JavaScript SDK. Its checkout is pinned to a reviewed commit. The fixture generator builds three unsigned, synthetic transactions with the public 2223 address. It hashes the original timestamped bytes independently of the Go parser.

Run the generator with Node 24 from the SDK root. Set TRI_SDK_CASES to the absolute path of its JSON output. Copy sdk_test.go into bchain/coins/triangles in a temporary checkout of the pinned fork and run the Go commands in the workflow with libzmq3-dev installed. This also exercises Blockbook's embedded chain bytes and loopback daemon tests. No external RPC, wallet or payment is involved.
