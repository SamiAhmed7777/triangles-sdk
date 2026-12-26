"""Public fixtures only. Never enter a private mnemonic; no secret is persisted."""
import json, pathlib, unittest
from hdwallet import HDWallet
from hdwallet.derivations import CustomDerivation
from hdwallet.hds import BIP32HD
from hdwallet.mnemonics import BIP39Mnemonic
from triangles import Triangles, derive_receiving_address_range, derive_account_address
VECTORS=json.loads(pathlib.Path(__file__).with_name('seed-fixtures.json').read_text())
class SeedPortability(unittest.TestCase):
    def test_current_12_and_24_word_recovery(self):
        for v in VECTORS:
            with self.subTest(words=v['words'],phrase=bool(v['phrase'])):
                mnemonic='abandon '*(v['words']-1)+('about' if v['words']==12 else 'art')
                def reopen():
                    w=HDWallet(cryptocurrency=Triangles,hd=BIP32HD,passphrase=v['phrase'])
                    w.from_mnemonic(mnemonic=BIP39Mnemonic(mnemonic=mnemonic))
                    w.from_derivation(CustomDerivation(path="m/44'/2223'/0'"))
                    return w.xpublic_key()
                xpub=reopen()
                self.assertEqual(xpub,v['xpub'])
                self.assertEqual(reopen(),xpub)
                self.assertEqual(derive_account_address(xpub,0),v['addresses'][0])
                self.assertEqual(derive_receiving_address_range(xpub,1,100,known_index=0,
                    known_address=v['addresses'][0]),v['addresses'][1:101])
                self.assertEqual(derive_account_address(reopen(),101),v['addresses'][101])
    def test_wrong_phrase_does_not_match_anchor(self):
        for v in VECTORS:
            if v['phrase']:
                other=next(q for q in VECTORS if q['words']==v['words'] and not q['phrase'])
                with self.assertRaises(ValueError):
                    derive_receiving_address_range(other['xpub'],1,100,known_index=0,
                        known_address=v['addresses'][0])
if __name__=='__main__':unittest.main(verbosity=2)
