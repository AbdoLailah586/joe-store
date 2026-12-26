import storeHandler from './store.js';

export default async function handler(req, res) {
  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
  } catch {
    return res.status(400).json({ error: 'Invalid JSON' });
  }

  const urlPath = String(req.url || '').split('?')[0];
  const action = String(req.query?.action || '').trim().toLowerCase()
    || (urlPath.endsWith('/totp-setup') ? 'setup'
      : urlPath.endsWith('/totp-confirm') ? 'confirm'
        : urlPath.endsWith('/totp-verify-login') ? 'verify-login'
          : urlPath.endsWith('/totp-disable') ? 'disable'
            : '');

  if (action === 'setup') {
    req.body = { method: 'setupTotp', args: [body.userId] };
  } else if (action === 'confirm') {
    req.body = { method: 'confirmTotp', args: [body.userId, body.code] };
  } else if (action === 'verify-login') {
    req.body = { method: 'completeSecondFactor', args: [body.code] };
  } else if (action === 'disable') {
    req.body = { method: 'disableTotp', args: [body.userId, body.code || body.password] };
  } else {
    return res.status(400).json({ error: 'Invalid TOTP action' });
  }

  return storeHandler(req, res);
}
