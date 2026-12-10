const OWN_ID_COMMAND = /^我的\s*line\s*id$/i;

export function ownLineIdReply(event) {
  if (event?.type !== 'message' || event.message?.type !== 'text') return null;
  if (event.source?.type !== 'user' || typeof event.source.userId !== 'string' || !event.source.userId) return null;
  if (typeof event.message.text !== 'string' || !OWN_ID_COMMAND.test(event.message.text.trim().replace(/\s+/g, ' '))) return null;
  return event.source.userId;
}
