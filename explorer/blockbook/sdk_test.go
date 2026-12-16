package triangles

import (
	"encoding/json"
	"os"
	"slices"
	"testing"

	"github.com/trezor/blockbook/bchain/coins/btc"
)

// Copied into a disposable checkout of the pinned TRI parser by CI.
func TestMerchantSDK(t *testing.T) {
	data, err := os.ReadFile(os.Getenv("TRI_SDK_CASES"))
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct{ Address, Amount, Raw, Txid string }
	if err := json.Unmarshal(data, &cases); err != nil {
		t.Fatal(err)
	}
	want := []int64{1, 13500000, 2222222000000}
	p := newParser(&btc.Configuration{})
	if len(cases) != len(want) || p.AmountDecimals() != 6 {
		t.Fatal("unexpected fixture count or precision")
	}
	for i, c := range cases {
		tx, err := p.ParseTx(decode(t, c.Raw))
		if err != nil {
			t.Fatal(err)
		}
		if tx.Time != 1405500418 || tx.Txid != c.Txid || len(tx.Vout) != 1 {
			t.Fatalf("case %d: incorrect timestamp, txid or output count", i)
		}
		out := tx.Vout[0]
		if !slices.Equal(out.ScriptPubKey.Addresses, []string{c.Address}) ||
			!out.ValueSat.IsInt64() || out.ValueSat.Int64() != want[i] {
			t.Fatalf("case %d: SDK destination or amount mismatch (%s TRI)", i, c.Amount)
		}
	}
}
