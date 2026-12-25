"""Mainnet TRI receiving addresses using the released python-hdwallet registry."""

# Re-export the original public names for existing SDK callers. The upstream
# classes are used directly; no local network definition or registry patch.
from hdwallet.cryptocurrencies.triangles import Mainnet, Triangles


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


def derive_receiving_address_range(
    account_xpub: str, start: int, count: int, *,
    known_index: int, known_address: str, account: int = 0,
) -> list[str]:
    """Preview up to 100 external-branch addresses after an independent check.

    The known address must be from the source wallet at the given receiving
    index, outside the requested range. BIP32 cannot attest coin type; this
    checks agreement with the caller's trusted address, not freshness or
    wallet discovery. No address is reserved, imported, or marked used.
    """
    if (type(start) is not int or type(count) is not int
            or not 0 <= start < 2**31 or not 1 <= count <= 100
            or start + count > 2**31):
        raise ValueError("Expected 1 to 100 non-hardened receiving indices")
    if (type(known_index) is not int or not 0 <= known_index < 2**31
            or start <= known_index < start + count):
        raise ValueError("Expected a known receiving index outside the requested range")
    if not isinstance(known_address, str) or len(known_address) != 34:
        raise ValueError("Expected a known TRI receiving address")
    if derive_account_address(account_xpub, known_index, account=account) != known_address:
        raise ValueError("Known receiving address does not match account xpub")

    # Each child starts at the same account xpub. Return only the complete
    # range, and reject a repeated address rather than offering a partial pool.
    addresses = [derive_account_address(account_xpub, index, account=account)
                 for index in range(start, start + count)]
    if len(set(addresses)) != count or known_address in addresses:
        raise ValueError("Duplicate receiving address in derived range")
    return addresses
