// Serves the submitted-artist list from the IMA_ENTRANTS_JSON setting, so it stays out of the public repo.
export default function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  try { return res.status(200).json(JSON.parse(process.env.IMA_ENTRANTS_JSON || '')); }
  catch { return res.status(404).json({error: 'The artist list is not set up yet.'}); }
}
