// Feature 9.1 - chat page: send without reloading and poll for new messages.
// Uses plain fetch + polling (no websockets) so it also works on Vercel.
(function () {
  const box = document.getElementById('chatMessages');
  const form = document.getElementById('chatForm');
  const input = document.getElementById('chatInput');
  if (!box || !form) return;

  const blockedNotice = document.getElementById('chatBlockedNotice');
  const blockedText = document.getElementById('chatBlockedText');
  const bottom = document.getElementById('bottom');
  let conversationId = box.dataset.conversationId;
  let lastId = Number(box.dataset.lastId) || 0;
  let sending = false;

  const scrollToBottom = () => {
    box.scrollTop = box.scrollHeight;
  };

  const fmtTime = (d) => new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const fmtDay = (d) =>
    new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

  const lastDay = () => {
    const days = box.querySelectorAll('.chat-day');
    return days.length ? days[days.length - 1].dataset.day : null;
  };

  const appendMessage = (m) => {
    if (box.querySelector(`.chat-row[data-id="${m.id}"]`)) return;
    const empty = document.getElementById('chatEmpty');
    if (empty) empty.remove();

    const day = fmtDay(m.createdAt);
    if (day !== lastDay()) {
      const sep = document.createElement('div');
      sep.className = 'chat-day text-center small text-muted my-3';
      sep.dataset.day = day;
      const span = document.createElement('span');
      span.textContent = day;
      sep.appendChild(span);
      box.insertBefore(sep, bottom);
    }

    const row = document.createElement('div');
    row.className = `chat-row ${m.mine ? 'mine' : 'theirs'}${m.hidden ? ' is-hidden' : ''}`;
    row.dataset.id = m.id;
    const bubble = document.createElement('div');
    bubble.className = 'chat-bubble';
    const text = document.createElement('div');
    text.className = 'chat-text';
    text.textContent = m.body; // textContent: never inject HTML from a message
    const meta = document.createElement('div');
    meta.className = 'chat-meta';
    meta.textContent = fmtTime(m.createdAt) + (m.mine ? ` • ${m.readAt ? 'Seen' : 'Sent'}` : '');
    bubble.append(text, meta);
    // Feature 11: report link on the other person's messages; the sender sees when a message is hidden.
    if (m.mine && m.hidden) {
      const flag = document.createElement('a');
      flag.className = 'chat-flag chat-flag-hidden';
      flag.href = '/reports/about-me';
      flag.textContent = 'Hidden after reports · see reasons';
      bubble.appendChild(flag);
    } else if (!m.mine && !m.hidden) {
      const flag = document.createElement(m.reportedByMe ? 'span' : 'a');
      flag.className = m.reportedByMe ? 'chat-flag' : 'chat-flag chat-report-link';
      flag.textContent = m.reportedByMe ? 'Reported' : 'Report';
      if (!m.reportedByMe) {
        flag.href = `/reports/new?type=message&id=${m.id}&returnTo=${encodeURIComponent(`/messages/${m.conversationId}`)}`;
      }
      bubble.appendChild(flag);
    }
    row.appendChild(bubble);
    box.insertBefore(row, bottom);
    lastId = Math.max(lastId, m.id);
  };

  const setCanSend = (canSend, reason) => {
    form.classList.toggle('d-none', !canSend);
    blockedNotice.classList.toggle('d-none', canSend);
    if (!canSend && reason) blockedText.textContent = reason;
  };

  const markSeen = (lastSeenId) => {
    if (!lastSeenId) return;
    box.querySelectorAll('.chat-row.mine').forEach((row) => {
      if (Number(row.dataset.id) <= lastSeenId) {
        const meta = row.querySelector('.chat-meta');
        meta.textContent = meta.textContent.replace(/Sent$/, 'Seen');
      }
    });
  };

  // Send (Enter submits, Shift+Enter adds a new line)
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = input.value.trim();
    if (!body || sending) return;
    sending = true;
    try {
      const res = await fetch(`/api${form.getAttribute('action')}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ body }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        // Feature 10.3: an unverified sender is asked to verify their account first.
        if (json.verifyUrl) {
          if (window.confirm(`${json.message}\n\nOpen the Account Verification page now?`)) {
            window.location.href = json.verifyUrl;
          }
          return;
        }
        if (res.status === 403) setCanSend(false, json.message);
        else alert(json.message || 'Could not send the message.');
        return;
      }
      input.value = '';
      if (!conversationId) {
        // First message of a new conversation: open the real thread page.
        window.location.href = `/messages/${json.data.conversationId}`;
        return;
      }
      appendMessage(json.data.message);
      scrollToBottom();
    } catch (err) {
      form.submit(); // network/JS problem: fall back to a normal form post
    } finally {
      sending = false;
    }
  });

  // Poll for new messages every 4 seconds while the tab is visible
  const poll = async () => {
    if (!conversationId || document.hidden) return;
    try {
      const res = await fetch(`/api/messages/${conversationId}/poll?after=${lastId}`, {
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
      });
      if (!res.ok) return;
      const json = await res.json();
      const { messages, canSend, iBlocked, lastSeenId } = json.data;
      const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
      messages.forEach(appendMessage);
      if (messages.length && nearBottom) scrollToBottom();
      markSeen(lastSeenId);
      setCanSend(
        canSend,
        iBlocked ? 'You have blocked this user. Unblock them to send messages.' : 'You cannot send messages to this user.'
      );
    } catch (err) {
      /* ignore transient network errors */
    }
  };

  scrollToBottom();
  setInterval(poll, 4000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) poll();
  });
})();
