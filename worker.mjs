// Cloud Edition retired. Retained only to let the existing Git integration deploy a safe, inactive endpoint.
export default {async fetch(){return new Response('AUREUS APEX Cloud Edition retired. Use the Windows Local Edition at http://127.0.0.1:8787/ after starting npm.cmd start.',{status:410,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}})}};
