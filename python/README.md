# TRI receiving addresses in Python

This optional adapter supplies a mainnet Triangles network definition to
[python-hdwallet](https://github.com/hdwallet-io/python-hdwallet/tree/v3.7.1).
Pass the class directly to the library. It does not register a global coin,
contact a node, check balances, verify payments or sign transactions.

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

## Compatibility

The adapter targets compressed P2PKH receiving addresses. Address and WIF
prefixes follow [triangles_v5 base58.h](https://github.com/SamiAhmed7777/triangles_v5/blob/671fea4967d8eae693461a0a8014b778411ce821/src/base58.h).
The standard BIP32 version bytes are a serialization convention. These tests
do not establish extended key import support in TRI7.

Current wallets use `m/44'/2223'/0'/0/i` as defined in [TRI7 seed.rs](https://github.com/SamiAhmed7777/tri7/blob/a6ded112c40c6cb2d11d0384ef2803b304f8c3f4/src/seed.rs).
The tests also select `2222` explicitly for older TRI fixtures. They check
indices 0 and 1 with an empty passphrase and index 2 with the public test
passphrase on each path against [TRI7 wallet tests](https://github.com/SamiAhmed7777/tri7/blob/a6ded112c40c6cb2d11d0384ef2803b304f8c3f4/src/wallet.rs).
There is no automatic path detection. Keep real recovery phrases out of
these examples and tests.
