# TRI Blockbook compatibility

The workflow checks the parser from [Blockbook PR 1975](https://github.com/trezor/blockbook/pull/1975) against the JavaScript SDK. Its checkout is pinned to a reviewed commit. The fixture generator builds three unsigned, synthetic transactions with the public 2223 address. It hashes the original timestamped bytes independently of the Go parser.

Run the generator with Node 24 from the SDK root. Set TRI_SDK_CASES to the absolute path of its JSON output. Copy sdk_test.go into bchain/coins/triangles in a temporary checkout of the pinned fork and run the Go commands in the workflow with libzmq3-dev installed. This also exercises Blockbook's embedded chain bytes and loopback daemon tests. No external RPC, wallet or payment is involved.

The separate classic-daemon job builds the pinned C++ daemon on Ubuntu 24.04 and runs TestClassicGenesis in a disposable Docker container. Its only interface is loopback. A temporary data directory starts at genesis, with staking and peer listening off. Blockbook must agree with the fixture on the network, tip, raw block, transaction timestamp and verbose transaction ID, and report an empty mempool. The job never publishes an image or uses an existing data directory. It does not exercise a synced chain or settlement.
