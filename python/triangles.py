"""Mainnet TRI receiving addresses for python-hdwallet. No registry mutation."""

from hdwallet.consts import (
    Addresses, Entropies, HDs, Info, Mnemonics, Networks, Seeds,
    XPrivateKeyVersions, XPublicKeyVersions,
)
from hdwallet.cryptocurrencies.icryptocurrency import ICryptocurrency, INetwork
from hdwallet.eccs import SLIP10Secp256k1ECC


class Mainnet(INetwork):
    NAME = "mainnet"
    # triangles_v5/src/base58.h
    PUBLIC_KEY_ADDRESS_PREFIX = 65
    SCRIPT_ADDRESS_PREFIX = 28
    WIF_PREFIX = 128 + PUBLIC_KEY_ADDRESS_PREFIX
    # Standard BIP32 serialization, as in contrib/upstream/triangles/bitcoinlib.
    XPRIVATE_KEY_VERSIONS = XPrivateKeyVersions({"P2PKH": 0x0488ADE4})
    XPUBLIC_KEY_VERSIONS = XPublicKeyVersions({"P2PKH": 0x0488B21E})
    MESSAGE_PREFIX = None


class Triangles(ICryptocurrency):
    NAME = "Triangles"
    SYMBOL = "TRI"
    INFO = Info({"SOURCE_CODE": "https://github.com/SamiAhmed7777/tri7"})
    ECC = SLIP10Secp256k1ECC
    COIN_TYPE = 2223
    SUPPORT_BIP38 = False
    NETWORKS = Networks({"MAINNET": Mainnet})
    DEFAULT_NETWORK = NETWORKS.MAINNET
    ENTROPIES = Entropies({"BIP39"})
    MNEMONICS = Mnemonics({"BIP39"})
    SEEDS = Seeds({"BIP39"})
    HDS = HDs({"BIP32", "BIP44"})
    DEFAULT_HD = HDS.BIP44
    DEFAULT_PATH = f"m/44'/{COIN_TYPE}'/0'/0/0"
    ADDRESSES = Addresses(("P2PKH",))
    DEFAULT_ADDRESS = ADDRESSES.P2PKH
    SEMANTICS = ["p2pkh"]
    DEFAULT_SEMANTIC = "p2pkh"


def derive_account_address(account_xpub: str, index: int, *, change: int = 0, account: int = 0) -> str:
    """Derive a mainnet P2PKH address from a BIP44 account-level public key.

    The caller must independently verify the account xpub's origin and path.
    BIP32 serialization cannot attest the coin type or ancestry (including
    current 2223 versus explicit legacy 2222). No seed, private key or network
    access is required. Start from the account key each time: BIP32HD's
    from_derivation advances its mutable state rather than resetting it.
    """
    import re

    from hdwallet import HDWallet
    from hdwallet.derivations import CustomDerivation
    from hdwallet.exceptions import Error
    from hdwallet.hds import BIP32HD
    from hdwallet.keys import deserialize

    for value in (account, index):
        if type(value) is not int or not 0 <= value < 2**31:
            raise ValueError("Expected non-hardened account and address indices")
    if type(change) is not int or change not in (0, 1):
        raise ValueError("Expected receiving (0) or change (1) branch")
    if not isinstance(account_xpub, str) or not re.fullmatch(
        r"xpub[1-9A-HJ-NP-Za-km-z]{107}", account_xpub
    ):
        raise ValueError("Expected a standard BIP32 account xpub")

    try:
        version, depth, _, child, _, public = deserialize(account_xpub)
        if (version != bytes.fromhex("0488b21e") or depth != 3
                or child != (account | 0x80000000)
                or len(public) != 33 or public[0] not in (2, 3)):
            raise ValueError("Expected matching hardened account-level xpub")
        wallet = HDWallet(cryptocurrency=Triangles, hd=BIP32HD)
        wallet.from_xpublic_key(account_xpub)
        wallet.from_derivation(CustomDerivation(path=f"m/{change}/{index}"))
        if wallet.depth() != 5 or wallet.index() != index or wallet.private_key() is not None:
            raise ValueError("Unexpected derived key")
        address = wallet.address()
        if not isinstance(address, str) or len(address) != 34 or not address.startswith("T"):
            raise ValueError("Unexpected derived address")
        return address
    except (Error, ValueError, OverflowError):
        # Never return a partial result or include the supplied xpub in errors.
        raise ValueError("Invalid account xpub or child derivation") from None
