// Serves the submitted-artist list from the IMA_ENTRANTS_JSON setting (kept out of the public repo) to the signed-in owner.
import {route, send} from '../lib/http.mjs';
export default route(async ({res}) => {
  try { return send(res, 200, JSON.parse(process.env.IMA_ENTRANTS_JSON || '')); }
  catch { return send(res, 404, {error: 'The artist list is not set up yet.'}); }
});
