// Resposta em JSON que o site, em outro endereço, pode ler.
export const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "content-type", "Access-Control-Max-Age": "86400" };
export const json = (o, status = 200) => Response.json(o, { status, headers: { ...CORS, "Cache-Control": "no-store" } });
