// Two-player link. The two browsers talk directly to each other (WebRTC data channels).
// To find each other they need a go-between for the first handshake only: here, the free public PeerJS
// server, spoken to with its plain WebSocket protocol. No game data passes through it.
// The go-between is kept in one place (signal) so another one, such as a QR-code exchange, can replace it.
const SIGNAL = 'wss://0.peerjs.com/peerjs';
// STUN lets each browser learn its public address, which is enough when at least one side has an ordinary home router.
// TURN (a relay) is needed when neither side can be reached directly: a phone on mobile data, some office and campus Wi-Fi.
// There is no free public relay any more (the PeerJS ones were shut down), so RELAY is empty: put a TURN entry
// here ({ urls, username, credential } from a provider's dashboard) to make those cases work.
const RELAY = [];
const ICE = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
  ...RELAY,
];
const NO_PATH = RELAY.length ? 'Could not connect to your friend.' : 'Could not connect. Put both devices on the same Wi-Fi and try again: mobile data often cannot connect directly.';
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alikes (0/O, 1/I/L)
const rid = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => ALPHA[b % ALPHA.length]).join('');
const pid = (code) => 'skywars-coop-' + code;
// The public server only passes on handshake messages shaped exactly like the PeerJS library's own, so these match them.
const CID = 'dc_skywars';
const desc = (d) => ({ type: d.type, sdp: d.sdp });

// h: { onStatus(text), onOpen(role, code), onClose(reason), onMsg(array) }
export function createLink(h) {
  let answered = false; // the host replied, so the code was right: a failure after that is the network path
  const addIce = async (c) => { try { await pc.addIceCandidate(c); } catch (e) { /* one bad candidate must not cost the others */ } };
  let ws = null, beat = 0, pc = null, ev = null, st = null, role = null, code = '', open = false, peer = null, queue = [], timer = 0, quiet = false;

  const sig = (o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
  function closeSignal() {
    clearInterval(beat);
    if (ws) { ws.onclose = ws.onerror = ws.onmessage = null; try { ws.close(); } catch (e) { /* already closed */ } ws = null; }
  }
  function closePeer() {
    for (const c of [ev, st]) if (c) { c.onclose = c.onmessage = c.onopen = null; try { c.close(); } catch (e) { /* closed */ } }
    if (pc) { pc.onconnectionstatechange = pc.onicecandidate = pc.ondatachannel = null; try { pc.close(); } catch (e) { /* closed */ } }
    pc = ev = st = peer = null; queue = [];
  }
  // The other side went away. A host keeps the room open so the friend can come back with the same code.
  function drop(reason) {
    const was = open;
    open = false;
    clearTimeout(timer);
    closePeer();
    if (role === 'guest' || !ws) { closeSignal(); role = null; }
    if (was || role === null) h.onClose(reason);
    if (role === 'host') h.onStatus('Room ' + code + ' is open. Waiting for your friend.');
  }
  function fail(text) { quiet = true; closePeer(); closeSignal(); role = null; open = false; clearTimeout(timer); h.onClose(text); }

  function wire(ch) {
    ch.onmessage = (m) => { let d; try { d = JSON.parse(m.data); } catch (e) { return; } if (Array.isArray(d)) h.onMsg(d); };
    if (ch.label === 'ev') {
      ev = ch;
      ch.onopen = () => { open = true; clearTimeout(timer); if (role === 'guest') closeSignal(); h.onOpen(role, code); };
      ch.onclose = () => drop('Your friend left the game.');
      if (ch.readyState === 'open') ch.onopen();
    } else st = ch;
  }
  function makePc(dst) {
    peer = dst;
    pc = new RTCPeerConnection({ iceServers: ICE });
    pc.onicecandidate = (e) => { if (e.candidate && e.candidate.candidate) sig({ type: 'CANDIDATE', dst, payload: { candidate: { candidate: e.candidate.candidate, sdpMid: e.candidate.sdpMid, sdpMLineIndex: e.candidate.sdpMLineIndex }, type: 'data', connectionId: CID } }); };
    pc.onconnectionstatechange = () => { if (pc && (pc.connectionState === 'failed' || pc.connectionState === 'closed')) drop(open ? 'The connection to your friend was lost.' : NO_PATH); };
    pc.ondatachannel = (e) => wire(e.channel);
  }
  async function onSignal(d) {
    try {
      if (d.type === 'OFFER' && role === 'host') {
        if (pc && open) return; // two players only
        closePeer();
        makePc(d.src);
        h.onStatus('Your friend is connecting.');
        await pc.setRemoteDescription(d.payload.sdp);
        for (const c of queue.splice(0)) await addIce(c);
        const ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);
        sig({ type: 'ANSWER', dst: d.src, payload: { sdp: desc(pc.localDescription), type: 'data', connectionId: CID, browser: 'chrome' } });
      } else if (d.type === 'ANSWER' && role === 'guest' && pc) {
        answered = true;
        await pc.setRemoteDescription(d.payload.sdp);
        for (const c of queue.splice(0)) await addIce(c);
      } else if (d.type === 'CANDIDATE' && d.payload && d.payload.candidate) {
        if (pc && pc.remoteDescription && d.src === peer) await addIce(d.payload.candidate); else queue.push(d.payload.candidate);
      }
    } catch (e) { /* a stale or malformed handshake message: ignore it */ }
  }
  function signal(id, ready) {
    quiet = false;
    ws = new WebSocket(SIGNAL + '?key=peerjs&id=' + id + '&token=' + rid(10).toLowerCase() + '&version=1.5.4');
    ws.onmessage = (m) => {
      let d;
      try { d = JSON.parse(m.data); } catch (e) { return; }
      if (d.type === 'OPEN') { beat = setInterval(() => sig({ type: 'HEARTBEAT' }), 5000); ready(); }
      else if (d.type === 'ID-TAKEN') fail('That room code is already in use. Try hosting again.');
      else if (d.type === 'EXPIRE') { if (!open && role === 'guest') fail('No game found with that code.'); }
      else if (d.type === 'ERROR' || d.type === 'INVALID-KEY') fail('The matchmaking service refused the connection.');
      else onSignal(d);
    };
    ws.onerror = () => { if (!quiet) fail('Could not reach the matchmaking service. Check your connection and try again.'); };
    ws.onclose = () => { if (!quiet && !open) fail('The matchmaking service closed the connection.'); else if (role === 'host' && !open) { role = null; h.onClose('The room closed.'); } };
  }

  return {
    get role() { return role; },
    get open() { return open; },
    get code() { return code; },
    host() {
      if (role) return;
      role = 'host'; code = rid(5);
      h.onStatus('Opening a room.');
      signal(pid(code), () => h.onStatus('Room ' + code + ' is open. Waiting for your friend.'));
    },
    join(c) {
      if (role) return;
      code = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (code.length !== 5) { h.onClose('Enter the five-character code your friend sees.'); return; }
      role = 'guest'; answered = false;
      h.onStatus('Looking for room ' + code + '.');
      timer = setTimeout(() => { if (!open) fail(answered ? NO_PATH : 'Could not connect. Check the code, and that your friend is still hosting.'); }, 20000);
      signal('skywars-g-' + rid(12), async () => {
        try {
          makePc(pid(code));
          wire(pc.createDataChannel('ev'));
          wire(pc.createDataChannel('st', { ordered: false, maxRetransmits: 0 }));
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          sig({ type: 'OFFER', dst: pid(code), payload: { sdp: desc(pc.localDescription), type: 'data', connectionId: CID, label: CID, reliable: true, serialization: 'json', browser: 'chrome' } });
        } catch (e) { fail('This browser could not start a connection.'); }
      });
    },
    // reliable: events that must arrive, in order. Otherwise: position updates, where only the newest matters.
    send(arr, reliable) {
      const ch = reliable || !st || st.readyState !== 'open' ? ev : st;
      if (open && ch && ch.readyState === 'open') { try { ch.send(JSON.stringify(arr)); } catch (e) { /* buffer full: skip this one */ } }
    },
    close() { quiet = true; const was = open || role; open = false; clearTimeout(timer); closePeer(); closeSignal(); role = null; if (was) h.onClose('You left co-op.'); },
  };
}
