"""Cross-check only the public BIP39 fixture used by TRI7 wallet::seed_tests."""

import hashlib
import unittest

from hdwallet import HDWallet
from hdwallet.derivations import BIP44Derivation, CustomDerivation
from hdwallet.hds import BIP32HD
from hdwallet.mnemonics import BIP39Mnemonic

from triangles import Mainnet, Triangles, derive_account_address, derive_receiving_address_range

MN12 = "abandon " * 11 + "about"


class TrianglesTests(unittest.TestCase):
    def test_native_registry_and_compatibility_imports(self):
        from hdwallet.cryptocurrencies import CRYPTOCURRENCIES
        from hdwallet.cryptocurrencies.triangles import (
            Mainnet as NativeMainnet, Triangles as NativeTriangles,
        )

        self.assertIs(Triangles, NativeTriangles)
        self.assertIs(Mainnet, NativeMainnet)
        self.assertIs(CRYPTOCURRENCIES.cryptocurrency("Triangles"), Triangles)
        self.assertIs(Triangles.DEFAULT_NETWORK, Mainnet)
        self.assertEqual(Triangles.COIN_TYPE, 2223)
        self.assertEqual(Triangles.DEFAULT_PATH, "m/44'/2223'/0'/0/0")
        self.assertEqual(Mainnet.PUBLIC_KEY_ADDRESS_PREFIX, 65)
        self.assertEqual(Mainnet.SCRIPT_ADDRESS_PREFIX, 28)
        self.assertEqual(Mainnet.WIF_PREFIX, 193)
        self.assertEqual(Mainnet.XPUBLIC_KEY_VERSIONS.P2PKH, 0x0488B21E)
        self.assertEqual(Mainnet.XPRIVATE_KEY_VERSIONS.P2PKH, 0x0488ADE4)

    def test_signed_message_prefix_matches_native_wallet_serialization(self):
        # Classic strMessageMagic (main.cpp), serialized via CDataStream
        # (rpcwallet.cpp), and TRI7 message_hash (src/gui/state.rs) both
        # encode the 26-byte magic with its CompactSize length exactly once.
        magic = b"Triangles Signed Message:\n"
        prefix = Mainnet.MESSAGE_PREFIX.encode("ascii")
        self.assertEqual(prefix, bytes([len(magic)]) + magic)
        # Public message from TRI7's message_sign_roundtrip_and_tamper_detection.
        # Fixed dSHA256 of CompactSize(magic) || magic ||
        # CompactSize(message) || message; no signing or private key.
        for message, encoded_length, expected in (
            (b"tri7 test message", b"\x11",
             "df778b09469abd34d543dfbca6707959870fd95d2647858f5831120188ba8132"),
            (b"x" * 253, b"\xfd\xfd\x00",
             "a017c46153595bbdfe28f11c7437136ad2cc38d084beec35779e70930b3a63b9"),
        ):
            with self.subTest(length=len(message)):
                preimage = prefix + encoded_length + message
                digest = hashlib.sha256(hashlib.sha256(preimage).digest()).hexdigest()
                self.assertEqual(digest, expected)

    def test_receiving_addresses(self):
        for coin, index, phrase, expected in (
            (2223, 0, "", "TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6"),
            (2223, 1, "", "TBJZfB8YUHdo1iXSa1TRtoycL8rHAmiUPk"),
            (2223, 2, "25th word", "TVV38ypCEuAZVcvbE3WFMgKcqdUxAzSnVr"),
            (2222, 0, "", "TDrHzzu8pwHh1i4p2UwCFcQi3ktsBXpDDy"),
            (2222, 1, "", "TTnL9domAvoj5jbEdFdWegx3J9GpguXeKs"),
            (2222, 2, "25th word", "TSp4ApzLKoZ3SdHCHT6nTL6WP4Nhxdnpds"),
        ):
            with self.subTest(coin=coin, index=index):
                wallet = HDWallet(cryptocurrency=Triangles, hd=BIP32HD, passphrase=phrase)
                wallet.from_mnemonic(mnemonic=BIP39Mnemonic(mnemonic=MN12))
                wallet.from_derivation(BIP44Derivation(coin_type=coin, address=index))
                self.assertEqual(wallet.path(), f"m/44'/{coin}'/0'/0/{index}")
                self.assertEqual(wallet.address(), expected)

    def test_upstream_derivation_path_bounds_and_grammar(self):
        # HDWallet 3.8.0 accepted these malformed/out-of-range paths. Test
        # upstream's parser directly as callers can use the re-exported
        # network definition with the upstream API, not only the SDK helper.
        from hdwallet.exceptions import DerivationError

        for path in ("m/0/2147483648", "m/0/4294967296", "m////0", "m/m/0"):
            with self.subTest(path=path), self.assertRaises(DerivationError):
                CustomDerivation(path=path)
        for path in ("m/0/2147483647", "m/44'/2222'/0'/0/0", "m/44'/2223'/0'/0/0"):
            with self.subTest(path=path):
                self.assertEqual(CustomDerivation(path=path).path(), path)

    def test_default_is_current(self):
        wallet = HDWallet(cryptocurrency=Triangles)
        wallet.from_mnemonic(mnemonic=BIP39Mnemonic(mnemonic=MN12))
        self.assertEqual(wallet.path(), "m/44'/2223'/0'/0/0")
        self.assertEqual(wallet.address(), "TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6")

    def test_public_key_only(self):
        public_key = "03a6212cad0d8dd17792309c23668ba37aceaf38bbe7e4e6f67e0f4dfeb18579a1"
        wallet = HDWallet(cryptocurrency=Triangles).from_public_key(public_key=public_key)
        self.assertEqual(wallet.address(), "TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6")
        self.assertIsNone(wallet.private_key())


class AccountPublicKeyTests(unittest.TestCase):
    # Generated independently from the public MN12 fixture using BIP39
    # PBKDF2-HMAC-SHA512, BIP32 HMAC-SHA512, OpenSSL secp256k1 public
    # points, HASH160 and Base58Check. Never use these for actual payments.
    VECTORS = (
        (2223, "",
         "xpub6CfWssXb4brAT8kdwpDM4TAuWXJvrXCed52ZVgkYCprJxgrEFe3etQjLcfxhGVD53kqzbsYXF4SpeMQhSW9FVnZkgGTnqkg6DbNKan9HZmE",
         ((0, 0, "TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6"),
          (0, 1, "TBJZfB8YUHdo1iXSa1TRtoycL8rHAmiUPk"),
          (1, 2, "TSDLg1CRzpY5MUhUndF4U9GMyBy3Cz3wrP"),
          (0, 2147483647, "TVYLJoWneynVd1KHepKdLD6CQuhpjtaV4x"))),
        (2222, "",
         "xpub6CEEUYyDWaKtyEVuu6U5VZpAP8jK9aB5z56JEdxoGg9C9MJZno3YgyyiR1SBfq2Bomj53jjqNKWLsBdZ6ZUgLoN239VbdiPbfcfFbWnpFPH",
         ((0, 0, "TDrHzzu8pwHh1i4p2UwCFcQi3ktsBXpDDy"),
          (0, 1, "TTnL9domAvoj5jbEdFdWegx3J9GpguXeKs"),
          (1, 2, "TH6JDJzrBK44kZgVB5wTDk3WhkB5Q8KdDJ"),
          (0, 2147483647, "TJKQNNqegtVjBNhqsmoJ481f5CGJNC462N"))),
        (2223, "25th word",
         "xpub6DAuuCUu2C2HSamAy4x3g95AcYvG4N1rshLoKXiogPK98PLbZ26h4VyjcWB6pv1JRzxffU54kDLWFEAatSJipyJRVDtpC546qH1y32E9YNZ",
         ((0, 2, "TVV38ypCEuAZVcvbE3WFMgKcqdUxAzSnVr"),
          (1, 0, "TSxn4FL88XjxWYMfVTDpKVpGoT8qGVgG2M"))),
        (2222, "25th word",
         "xpub6CMipAKUyymLvo8MjpHRgxxA6M7A4zmRYCzNppSwicXNpuTfuWJrZTUjg2VULEmNcdzEFkM2gDopSHdU3zKh3rFsaCGuLRMLv3v3Nce28kd",
         ((0, 2, "TSp4ApzLKoZ3SdHCHT6nTL6WP4Nhxdnpds"),
          (1, 0, "TE9ySHnuBE3z2sPAm3g7iGGkooLD6L7qiw"))),
    )

    def test_account_xpub_vectors_and_repeatability(self):
        for coin, phrase, xpub, addresses in self.VECTORS:
            with self.subTest(coin=coin, phrase=phrase):
                wallet = HDWallet(cryptocurrency=Triangles, hd=BIP32HD, passphrase=phrase)
                wallet.from_mnemonic(mnemonic=BIP39Mnemonic(mnemonic=MN12))
                wallet.from_derivation(CustomDerivation(path=f"m/44'/{coin}'/0'"))
                self.assertEqual(wallet.xpublic_key(), xpub)
                # Calling for later indices then repeating earlier ones must
                # not silently derive from the last address's child.
                for change, index, expected in (*addresses, *reversed(addresses)):
                    self.assertEqual(derive_account_address(xpub, index, change=change), expected)

    def test_nonzero_account_requires_matching_account_number(self):
        xpub = "xpub6CfWssXb4brAWgqeZvz6VUxkqzC3HPJXdLXwu3pnYhN5iArg8uBxo1ViWQRUMiYnQhsFdzfeyYiKx7moPDyY9jA67sDBvF5f9DXArQNhUDz"
        self.assertEqual(derive_account_address(xpub, 0, account=1),
                         "TV6ZBK4wa7t33QJqAVfnRBpPbWvypqMDxp")
        with self.assertRaises(ValueError):
            derive_account_address(xpub, 0)

    def test_receiving_range_matches_public_recovery_fixtures(self):
        for coin, phrase, xpub, vectors in self.VECTORS:
            with self.subTest(coin=coin, phrase=phrase):
                anchor = 2 if phrase else 0
                known = next(address for branch, index, address in vectors
                             if branch == 0 and index == anchor)
                start = 3 if phrase else 1
                # Compare every child with a fresh seed-derived wallet using
                # only the published mnemonic, not the helper under test.
                expected = []
                for index in range(start, start + 3):
                    wallet = HDWallet(cryptocurrency=Triangles, hd=BIP32HD, passphrase=phrase)
                    wallet.from_mnemonic(mnemonic=BIP39Mnemonic(mnemonic=MN12))
                    wallet.from_derivation(BIP44Derivation(coin_type=coin, address=index))
                    expected.append(wallet.address())
                kwargs = dict(known_index=anchor, known_address=known)
                self.assertEqual(derive_receiving_address_range(xpub, start, 3, **kwargs), expected)
                self.assertEqual(derive_receiving_address_range(xpub, start, 3, **kwargs), expected)
                self.assertEqual(len(set(expected)), 3)
                self.assertNotIn(known, expected)
                if not phrase:
                    last = next(address for branch, index, address in vectors
                                if branch == 0 and index == 2**31 - 1)
                    self.assertEqual(derive_receiving_address_range(xpub, 2**31 - 1, 1, **kwargs), [last])

    def test_receiving_range_rejects_wrong_anchor_and_invalid_bounds(self):
        xpub, known = self.VECTORS[0][2], self.VECTORS[0][3][0][2]
        options = dict(known_index=0, known_address=known)
        for start, count in ((-1, 1), (True, 1), ("1", 1), (1, True),
                             (1, 0), (1, 101), (1, 1.0), (2**31, 1), (2**31-1, 2), (0, 1)):
            with self.subTest(start=start, count=count), self.assertRaises(ValueError):
                derive_receiving_address_range(xpub, start, count, **options)
        for anchor in (-1, True, "0", 2**31, 1):
            with self.subTest(anchor=anchor), self.assertRaises(ValueError):
                derive_receiving_address_range(xpub, 1, 2, known_index=anchor, known_address=known)
        for address in (None, b"T", "T", known.lower(), self.VECTORS[1][3][0][2]):
            with self.subTest(address=address), self.assertRaises(ValueError):
                derive_receiving_address_range(xpub, 1, 2, known_index=0, known_address=address)
        with self.assertRaises(ValueError):
            derive_receiving_address_range(xpub, 1, 2, account=1, **options)

    def test_receiving_range_rejects_partial_or_duplicate_results(self):
        from unittest.mock import patch

        xpub, known = self.VECTORS[0][2], self.VECTORS[0][3][0][2]
        child = self.VECTORS[0][3][1][2]
        for values in ([known, child, ValueError("invalid child")],
                       [known, child, child], [known, known, child]):
            with patch("triangles.derive_account_address", side_effect=values), self.assertRaises(ValueError):
                derive_receiving_address_range(xpub, 1, 2, known_index=0, known_address=known)

    def test_receiving_range_nonzero_account_and_count_limit(self):
        xpub = "xpub6CfWssXb4brAWgqeZvz6VUxkqzC3HPJXdLXwu3pnYhN5iArg8uBxo1ViWQRUMiYnQhsFdzfeyYiKx7moPDyY9jA67sDBvF5f9DXArQNhUDz"
        known = "TV6ZBK4wa7t33QJqAVfnRBpPbWvypqMDxp"
        addresses = derive_receiving_address_range(xpub, 1, 100, account=1,
                                                    known_index=0, known_address=known)
        self.assertEqual(len(set(addresses)), 100)
        self.assertNotIn(known, addresses)
        for index in (1, 100):
            wallet = HDWallet(cryptocurrency=Triangles, hd=BIP32HD)
            wallet.from_mnemonic(mnemonic=BIP39Mnemonic(mnemonic=MN12))
            wallet.from_derivation(BIP44Derivation(coin_type=2223, account=1, address=index))
            self.assertEqual(addresses[index - 1], wallet.address())

    def test_partial_derivation_fails_closed(self):
        from unittest.mock import patch

        # A BIP32 invalid-child event cannot return an intermediate address.
        with patch.object(BIP32HD, "drive", return_value=None), self.assertRaises(ValueError):
            derive_account_address(self.VECTORS[0][2], 0)

    def test_rejects_invalid_path_arguments(self):
        xpub = self.VECTORS[0][2]
        for index in (-1, 2**31, True, "1", 1.0):
            with self.subTest(index=index), self.assertRaises(ValueError):
                derive_account_address(xpub, index)
        for change in (-1, 2, True, "0"):
            with self.subTest(change=change), self.assertRaises(ValueError):
                derive_account_address(xpub, 0, change=change)
        for account in (-1, 2**31, True, "0", 1):
            with self.subTest(account=account), self.assertRaises(ValueError):
                derive_account_address(xpub, 0, account=account)

    def test_rejects_wrong_key_scope_and_malformed_keys(self):
        from base58 import b58decode_check, b58encode_check

        xpub = self.VECTORS[0][2]
        decoded = b58decode_check(xpub)
        # Valid checksums on wrong metadata must still be rejected.
        wrong_depth = b58encode_check(decoded[:4] + bytes([4]) + decoded[5:]).decode()
        wrong_child = b58encode_check(decoded[:9] + bytes(4) + decoded[13:]).decode()
        wrong_version = b58encode_check(bytes.fromhex("043587cf") + decoded[4:]).decode()
        bad_point = b58encode_check(decoded[:45] + bytes([2]) + b"\xff" * 32).decode()
        private_version = b58encode_check(bytes.fromhex("0488ade4") + decoded[4:45] + bytes(33)).decode()
        corrupt = xpub[:-1] + ("2" if xpub[-1] == "1" else "1")
        for invalid in (None, b"xpub", "", xpub + " ", xpub + "\n", corrupt,
                        wrong_depth, wrong_child, wrong_version, bad_point, private_version):
            with self.subTest(key_type=type(invalid).__name__), self.assertRaises(ValueError):
                derive_account_address(invalid, 0)


if __name__ == "__main__":
    unittest.main()
