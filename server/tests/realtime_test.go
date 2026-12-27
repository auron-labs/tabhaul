package tests_test

import (
	"bufio"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"

	"keepsync-server/internal/config"
)

const realtimeTimeout = 3 * time.Second

type realtimeEvent struct {
	Type     string `json:"type"`
	DeviceID string `json:"device_id"`
}

func dialRealtime(server *TestServer, token, origin string) (*websocket.Conn, *http.Response, error) {
	header := http.Header{}
	if origin != "" {
		header.Set("Origin", origin)
	}
	return websocket.DefaultDialer.Dial(
		"ws"+strings.TrimPrefix(server.URL, "http")+"/realtime/ws?token="+url.QueryEscape(token), header)
}

func postSnapshot(t *testing.T, server *TestServer, token string) {
	t.Helper()
	body := []byte(`{"tabs":[{"tab_id":1,"window_id":1,"url":"https://example.com","title":"Example"}]}`)
	if status, raw := authedRequest(t, "POST", server.URL+"/tabs/snapshot", token, body); status != http.StatusOK {
		t.Fatalf("snapshot returned %d: %s", status, raw)
	}
}

func TestWebSocketDeliversChangesAndRevocation(t *testing.T) {
	server := setupTestServerWith(t, func(cfg *config.Config) { cfg.DevMode = true })
	defer server.Close()
	defer server.DB.Close()

	aliceID, aliceToken := activateDevMode(t, server, "alice@example.com")
	bobID, bobToken := activateDevMode(t, server, "alice@example.com")

	conn, _, err := dialRealtime(server, bobToken, "")
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	defer conn.Close()
	conn.SetReadDeadline(time.Now().Add(realtimeTimeout))

	// The pong proves the server has registered the connection.
	if err := conn.WriteMessage(websocket.TextMessage, []byte("ping")); err != nil {
		t.Fatalf("send ping: %v", err)
	}
	if _, msg, err := conn.ReadMessage(); err != nil || string(msg) != "pong" {
		t.Fatalf("expected pong, got %q, %v", msg, err)
	}

	postSnapshot(t, server, aliceToken)
	var evt realtimeEvent
	if err := conn.ReadJSON(&evt); err != nil {
		t.Fatalf("read change: %v", err)
	}
	if evt.Type != "tab_change" || evt.DeviceID != aliceID {
		t.Errorf("expected tab_change from %s, got %+v", aliceID, evt)
	}

	if status, raw := authedRequest(t, "DELETE", server.URL+"/devices/"+bobID, aliceToken, nil); status != http.StatusOK {
		t.Fatalf("revoke returned %d: %s", status, raw)
	}
	if err := conn.ReadJSON(&evt); err != nil {
		t.Fatalf("read revocation: %v", err)
	}
	if evt.Type != "device_revoked" || evt.DeviceID != bobID {
		t.Errorf("expected device_revoked for %s, got %+v", bobID, evt)
	}
	if _, _, err := conn.ReadMessage(); !websocket.IsCloseError(err, websocket.ClosePolicyViolation) {
		t.Errorf("expected the server to close the revoked connection, got %v", err)
	}
}

func TestSSEStreamsChangesImmediately(t *testing.T) {
	server := setupTestServerWith(t, func(cfg *config.Config) { cfg.DevMode = true })
	defer server.Close()
	defer server.DB.Close()

	aliceID, aliceToken := activateDevMode(t, server, "alice@example.com")
	_, bobToken := activateDevMode(t, server, "alice@example.com")

	client := &http.Client{Timeout: realtimeTimeout}
	resp, err := client.Get(server.URL + "/realtime/sse?token=" + url.QueryEscape(bobToken))
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer resp.Body.Close()
	lines := bufio.NewScanner(resp.Body)

	next := func() (evt realtimeEvent) {
		t.Helper()
		for lines.Scan() {
			if data, ok := strings.CutPrefix(lines.Text(), "data: "); ok {
				if err := json.Unmarshal([]byte(data), &evt); err != nil {
					t.Fatalf("parse %q: %v", data, err)
				}
				return evt
			}
		}
		t.Fatalf("stream ended: %v", lines.Err())
		return evt
	}

	if evt := next(); evt.Type != "connected" {
		t.Fatalf("expected connected, got %+v", evt)
	}
	postSnapshot(t, server, aliceToken)
	if evt := next(); evt.Type != "tab_change" || evt.DeviceID != aliceID {
		t.Errorf("expected tab_change from %s, got %+v", aliceID, evt)
	}
}

func TestWebSocketOriginPolicy(t *testing.T) {
	server := setupTestServerWith(t, func(cfg *config.Config) {
		cfg.DevMode = true
		cfg.AllowedOrigins = []string{"https://keepsync.example.com"}
	})
	defer server.Close()
	defer server.DB.Close()
	_, token := activateDevMode(t, server, "alice@example.com")

	for origin, want := range map[string]int{
		"https://keepsync.example.com":                        http.StatusSwitchingProtocols,
		"chrome-extension://kobnigfjacfmmadligfappcnbhnliojm": http.StatusSwitchingProtocols,
		"https://evil.example.com":                            http.StatusForbidden,
	} {
		conn, resp, err := dialRealtime(server, token, origin)
		if conn != nil {
			conn.Close()
		}
		if resp == nil {
			t.Fatalf("%s: no response: %v", origin, err)
		}
		if resp.StatusCode != want {
			t.Errorf("%s: got %d, want %d", origin, resp.StatusCode, want)
		}
	}
}

// A broadcast that races a disconnect must not crash the server.
func TestBroadcastWhileClientsDisconnect(t *testing.T) {
	server := setupTestServerWith(t, func(cfg *config.Config) {
		cfg.DevMode = true
		cfg.RateLimitPerMinute = 0
	})
	defer server.Close()
	defer server.DB.Close()
	_, token := activateDevMode(t, server, "alice@example.com")

	stop := make(chan struct{})
	var clients sync.WaitGroup
	for range 8 {
		clients.Add(1)
		go func() {
			defer clients.Done()
			for {
				select {
				case <-stop:
					return
				default:
				}
				if conn, _, err := dialRealtime(server, token, ""); err == nil {
					conn.Close()
				}
			}
		}()
	}
	for range 200 {
		postSnapshot(t, server, token)
	}
	close(stop)
	clients.Wait()
}
