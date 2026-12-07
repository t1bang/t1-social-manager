// Serves the submitted-artist list from the IMA_ENTRANTS_JSON setting, so it stays out of the public repo.
// Only on the .vercel.app addresses, which sit behind Vercel sign-in; custom domains like social.t1entertainment.com are public.
export function behindSignIn(headers = {}) {
  const hosts = [headers['x-forwarded-host'], headers.host].filter(Boolean).map(h => String(h).split(':')[0].toLowerCase());
  return hosts.length > 0 && hosts.every(h => h.endsWith('.vercel.app'));
}
export default function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!behindSignIn(req.headers)) return res.status(403).json({error: 'Open the planner at t1-social-manager.vercel.app to load the artist list.'});
  try { return res.status(200).json(JSON.parse(process.env.IMA_ENTRANTS_JSON || '')); }
  catch { return res.status(404).json({error: 'The artist list is not set up yet.'}); }
}
