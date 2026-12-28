# TRI receiving addresses in Python

This optional adapter uses the official mainnet Triangles definition in
[python-hdwallet v3.9.1](https://github.com/hdwallet-io/python-hdwallet/tree/v3.9.1),
pinned in `requirements.txt`. The existing `from triangles import Triangles`
and `from triangles import Mainnet` imports still work: they re-export the
upstream classes directly. The 3.9.1 pin also includes upstream BIP32 path
validation that rejects malformed paths and indices outside the non-hardened
index range instead of silently reinterpreting them. The SDK's own argument
validation still applies. The SDK does not mutate the registry, contact a
node, check balances, verify payments or sign transactions.

From this directory in a fresh virtual environment, run the offline checks
after installing the dependency.

```sh
python -m pip install -r requirements.txt
python -m unittest -v
```

## Convert a public key to a receiving address

This compressed public key comes from a published BIP39 test vector. Anyone
can derive its private key. Never send funds to this address.

```python
from hdwallet import HDWallet
from triangles import Triangles

public_key = "03a6212cad0d8dd17792309c23668ba37aceaf38bbe7e4e6f67e0f4dfeb18579a1"
wallet = HDWallet(cryptocurrency=Triangles).from_public_key(public_key=public_key)
assert wallet.address() == "TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6"
```

## Derive individual addresses from an account xpub (watch-only)

The account public key must already have been exported/derived by a trusted
wallet from the intended BIP44 path. For new TRI accounts use
`m/44'/2223'/account'`; for an old TRI backup explicitly identify the
historical `m/44'/2222'/account'` path. The standard xpub serialization does
**not** encode purpose or coin type. This helper checks version, depth and
hardened account number, not the origin of a key or ownership of funds.
Compare a known address with the source wallet before using a different
address. Keep real extended public keys private: they expose the account's
address history.

```python
from triangles import derive_account_address

# PUBLIC fixture for account 0, current 2223 path; never use for funds.
account_xpub = "xpub6CfWssXb4brAT8kdwpDM4TAuWXJvrXCed52ZVgkYCprJxgrEFe3etQjLcfxhGVD53kqzbsYXF4SpeMQhSW9FVnZkgGTnqkg6DbNKan9HZmE"
assert derive_account_address(account_xpub, 0) == "TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6"
assert derive_account_address(account_xpub, 1) == "TBJZfB8YUHdo1iXSa1TRtoycL8rHAmiUPk"
```

Set `change=1` for the change branch and `account=n` for a matching
nonzero hardened account. Indices are non-hardened integers. Each call starts
with a fresh public-only HDWallet instance to prevent a second request from
continuing the prior derivation. This is an offline address inspector, not
address reservation, gap-limit tracking, wallet import, balance monitoring or
automatic payment verification. It does not change the WooCommerce pool.

## Preview an address range with a source-wallet cross-check

`derive_receiving_address_range` returns a complete list of 1–100
consecutive external (receiving) addresses. Supply an independently verified
receiving address and its index from the same source wallet. That index must
be outside the requested range, so the known address is not offered for
reuse. A wrong account, mismatch, invalid index or failed child derivation
raises `ValueError` without returning a partial list.

```python
from triangles import derive_receiving_address_range

# Same PUBLIC account_xpub fixture as above; never use these for funds.
addresses = derive_receiving_address_range(
    account_xpub, start=1, count=2,
    known_index=0, known_address="TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6",
)
assert addresses[0] == "TBJZfB8YUHdo1iXSa1TRtoycL8rHAmiUPk"
```

The checked address confirms agreement with the supplied xpub, not whether
it came from current 2223 or legacy 2222. Identify the intended path in the
source wallet first. This is a **preview**, not an address allocator. Before
using addresses in a merchant pool, independently confirm the source wallet
can track and recover every address (including its discovery/gap limit),
that none were previously issued or used, and that no other store receives
the same addresses. The function does not advance wallet counters, query
the chain, or verify payments. Keep real xpubs private and use a trusted
offline environment.

## Compatibility

The adapter targets compressed P2PKH receiving addresses. Address and WIF
prefixes follow [triangles_v5 base58.h](https://github.com/SamiAhmed7777/triangles_v5/blob/671fea4967d8eae693461a0a8014b778411ce821/src/base58.h).
The standard BIP32 version bytes are a serialization convention. These tests
do not establish extended key import support in TRI7.

Current wallets use `m/44'/2223'/0'/0/i` as defined in [TRI7 seed.rs](https://github.com/SamiAhmed7777/tri7/blob/a6ded112c40c6cb2d11d0384ef2803b304f8c3f4/src/seed.rs).
The tests also select `2222` explicitly for older TRI fixtures. They check
indices 0 and 1 with an empty passphrase and index 2 with the public test
passphrase on each path against [TRI7 wallet tests](https://github.com/SamiAhmed7777/tri7/blob/a6ded112c40c6cb2d11d0384ef2803b304f8c3f4/src/wallet.rs).
For legacy recovery with a public fixture, select the old coin type explicitly
using `HDWallet(cryptocurrency=Triangles, hd=BIP32HD)` and
`BIP44Derivation(coin_type=2222, address=index)`, as in the regression tests.
The native default remains 2223; there is no automatic path detection or
fallback. Keep real recovery phrases out of these examples and tests.

The upstream signed-message prefix is `\x1aTriangles Signed Message:\n`.
The leading byte is CompactSize encoding of the 26-byte magic, not part of
the magic itself. This matches Classic's
[strMessageMagic](https://github.com/SamiAhmed7777/triangles_v5/blob/07c7492c41f62ce4b8f7609b77759a0653bd97c8/src/main.cpp#L446)
and [RPC serialization](https://github.com/SamiAhmed7777/triangles_v5/blob/07c7492c41f62ce4b8f7609b77759a0653bd97c8/src/rpcwallet.cpp#L472-L475),
and TRI7's [message_hash](https://github.com/SamiAhmed7777/tri7/blob/763850e02c79f1da9a08562123df568fa0a7b46b/src/gui/state.rs#L1831-L1841).
Do not length-prefix the already serialized prefix again. The regression
test checks the prefix bytes and public message hash fixtures; the SDK
does not implement signing or claim native signature interoperability.
