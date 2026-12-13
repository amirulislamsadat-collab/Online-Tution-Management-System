// External API: Digital Samba Embedded REST API (Member 4, Feature 14).
// Controllers call these functions; they never talk to Digital Samba directly.
// The developer key stays on the server. The browser only gets a join link with
// a personal token that works for one person in one room.

const API_URL = 'https://api.digitalsamba.com/api/v1';
const ROOM_HOURS = 3; // a room (and every token for it) stops working after 3 hours
const TIMEOUT_MS = 10000;

// Sends one request to Digital Samba and returns its JSON answer, or throws an error.
const callApi = async (method, path, body) => {
  const key = process.env.DIGITAL_SAMBA_DEVELOPER_KEY;
  if (!key) {
    throw new Error('Online classes are not set up yet: add DIGITAL_SAMBA_DEVELOPER_KEY to the .env file.');
  }

  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || `Digital Samba answered with status ${response.status}.`);
  }
  return data;
};

// The end of the room's life, ROOM_HOURS from now.
const expiryDate = () => new Date(Date.now() + ROOM_HOURS * 60 * 60 * 1000);

// Feature 14.1: a private room. The link alone is not enough to enter it.
const createRoom = async (name) => {
  const room = await callApi('POST', '/rooms', {
    friendly_url: name,
    privacy: 'private',
    // Digital Samba wants "YYYY-MM-DD hh:mm:ss" in UTC; it deletes the room at this time.
    expires_at: expiryDate().toISOString().slice(0, 19).replace('T', ' '),
    session_length: ROOM_HOURS * 60, // minutes; the call ends after this
    roles: ['moderator', 'speaker'],
    default_role: 'speaker',
  });
  return { name: room.friendly_url, url: room.room_url };
};

// A personal join link for one user to one room. The tutor joins as the moderator
// (can mute or remove people); a student joins as a speaker (camera and microphone).
const createJoinLink = async (roomName, userName, isOwner) => {
  const data = await callApi('POST', `/rooms/${roomName}/token`, {
    u: userName,
    role: isOwner ? 'moderator' : 'speaker',
    exp: Math.floor(expiryDate().getTime() / 1000), // seconds since 1970
  });
  return data.link; // the room URL with ?token=...
};

// Closes the room when the tutor ends the class (everyone still inside leaves).
const deleteRoom = (name) => callApi('DELETE', `/rooms/${name}`);

module.exports = {
  ROOM_HOURS,
  createRoom,
  createJoinLink,
  deleteRoom,
};
