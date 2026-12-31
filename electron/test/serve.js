// node serve.js PORT DIR [DELAY_S]: a static file server for the matrix tests (stand-in board origin)
const http = require('http'), fs = require('fs'), path = require('path');
const [port, dir, delay] = [+process.argv[2], process.argv[3], +(process.argv[4] || 0)];
setTimeout(() => http.createServer((q, r) => {
  const f = path.join(dir, decodeURIComponent(q.url.split(/[?#]/)[0]));
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : 'application/octet-stream' }); r.end(b); } });
}).listen(port, '127.0.0.1'), delay * 1000);
