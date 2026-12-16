//go:build unittest && classic

package triangles

import (
	"crypto/rand"
	"encoding/json"
	"net"
	"os"
	"os/exec"
	"testing"
	"time"
)

// Run only in the disposable --network none container. There is no configurable
// RPC destination, host wallet mount, peer connection or transaction broadcast.
func TestClassicGenesis(t *testing.T) {
	interfaces, err := net.Interfaces()
	if err != nil || len(interfaces) != 1 || interfaces[0].Flags&net.FlagLoopback == 0 {
		t.Fatal("requires an isolated loopback-only container")
	}
	dir := t.TempDir()
	t.Setenv("HOME", dir)
	password := rand.Text()
	config := "rpcuser=fixture\nrpcpassword=" + password + "\n"
	if err := os.WriteFile(dir+"/triangles.conf", []byte(config), 0600); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command("/usr/local/bin/trianglesd", "-datadir="+dir,
		"-server=1", "-daemon=0", "-rpcbind=127.0.0.1", "-rpcport=24113",
		"-notor=1", "-recovery-mode=1", "-i2p=0", "-listen=0", "-upnp=0",
		"-nobootstrap=1", "-snapshot=0", "-staking=0", "-keypool=1")
	cmd.Dir = dir
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() {
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
	}()

	cfg, err := json.Marshal(map[string]any{
		"rpc_url": "http://127.0.0.1:24113", "rpc_timeout": 3,
		"rpc_user": "fixture", "rpc_pass": password,
	})
	if err != nil {
		t.Fatal(err)
	}
	chain, err := NewTrianglesRPC(cfg, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer chain.Shutdown(t.Context())
	deadline := time.Now().Add(60 * time.Second)
	for {
		if err = chain.Initialize(); err == nil {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("classic daemon initialization: %v", err)
		}
		time.Sleep(500 * time.Millisecond)
	}
	info, err := chain.GetChainInfo()
	if err != nil || info.Chain != "main" || info.Blocks != 0 || info.Bestblockhash != genesisHash {
		t.Fatalf("unexpected chain info: %+v, %v", info, err)
	}
	block, err := chain.GetBlock("", 0)
	if err != nil {
		t.Fatal(err)
	}
	if block.Hash != genesisHash || block.Height != 0 || len(block.Txs) != 1 ||
		block.Txs[0].Txid != genesisID || block.Txs[0].Time != 1405500418 {
		t.Fatal("classic genesis differs from the public transaction fixture")
	}
	verbose, err := chain.GetBlockInfo(genesisHash)
	if err != nil || len(verbose.Txids) != 1 || verbose.Txids[0] != genesisID {
		t.Fatalf("verbose genesis disagreement: %v", err)
	}
	ids, err := chain.GetMempoolTransactions()
	if err != nil || len(ids) != 0 {
		t.Fatalf("expected an empty mempool: %v", err)
	}
}
