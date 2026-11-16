// Node requires an array for separate Set-Cookie fields. Flattening Headers with
// Object.fromEntries would merge cookies and can prevent the new session arriving.
/** @returns {Record<string,string|string[]>} */
export function nodeResponseHeaders(response){
 const headers=Object.fromEntries([...response.headers].filter(([name])=>name.toLowerCase()!=='set-cookie'));
 const cookies=response.headers.getSetCookie();
 return cookies.length?{...headers,'set-cookie':cookies}:headers;
}
