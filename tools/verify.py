"""Dependency-free browser QA. Requires Python 3 and Chrome or Edge.

Serves this repository on loopback, tests real browser behavior, and writes
desktop/mobile screenshots under .qa/. It never changes the user's browser profile.
"""
import base64
import functools
import http.server
import json
import os
from pathlib import Path
import shutil
import socket
import struct
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[1]
QA = ROOT / '.qa'


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def translate_path(self, path):
        if path.startswith('/Number-Explorer/'):
            path = path[len('/Number-Explorer'):]
        return super().translate_path(path)


class DevTools:
    """Small RFC 6455 client for local Chrome DevTools, using only stdlib."""
    def __init__(self, url):
        parsed = urllib.parse.urlsplit(url)
        self.socket = socket.create_connection((parsed.hostname, parsed.port), timeout=60)
        self.sequence = 0
        self.errors = []
        key = base64.b64encode(os.urandom(16)).decode()
        request = (f'GET {parsed.path} HTTP/1.1\r\nHost: {parsed.netloc}\r\n'
                   f'Upgrade: websocket\r\nConnection: Upgrade\r\n'
                   f'Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n')
        self.socket.sendall(request.encode())
        response = b''
        while not response.endswith(b'\r\n\r\n'):
            response += self.read(1)
        if response.split(b' ', 2)[1] != b'101':
            raise RuntimeError(response.decode())

    def read(self, count):
        data = bytearray()
        while len(data) < count:
            chunk = self.socket.recv(count - len(data))
            if not chunk:
                raise ConnectionError('Browser closed the debugging connection')
            data.extend(chunk)
        return bytes(data)

    def send(self, payload, opcode=1):
        mask = os.urandom(4)
        size = len(payload)
        header = bytes([0x80 | opcode])
        if size < 126:
            header += bytes([0x80 | size])
        elif size < 65536:
            header += bytes([0x80 | 126]) + struct.pack('!H', size)
        else:
            header += bytes([0x80 | 127]) + struct.pack('!Q', size)
        self.socket.sendall(header + mask + bytes(value ^ mask[i % 4] for i, value in enumerate(payload)))

    def receive(self):
        message = bytearray()
        while True:
            first, second = self.read(2)
            length = second & 127
            if length == 126:
                length = struct.unpack('!H', self.read(2))[0]
            elif length == 127:
                length = struct.unpack('!Q', self.read(8))[0]
            mask = self.read(4) if second & 128 else None
            data = self.read(length)
            if mask:
                data = bytes(value ^ mask[i % 4] for i, value in enumerate(data))
            opcode = first & 15
            if opcode == 8:
                raise ConnectionError('Browser closed the websocket')
            if opcode == 9:
                self.send(data, 10)
                continue
            if opcode == 10:
                continue
            message.extend(data)
            if first & 128:
                return json.loads(message)

    def call(self, method, **params):
        self.sequence += 1
        request_id = self.sequence
        self.send(json.dumps({'id': request_id, 'method': method, 'params': params}).encode())
        while True:
            response = self.receive()
            if response.get('method') == 'Runtime.exceptionThrown':
                self.errors.append(response['params'])
            if response.get('method') == 'Log.entryAdded' and response['params']['entry']['level'] == 'error':
                self.errors.append(response['params']['entry'])
            if response.get('id') == request_id:
                if 'error' in response:
                    raise RuntimeError(response['error'])
                return response.get('result', {})

    def evaluate(self, expression):
        result = self.call('Runtime.evaluate', expression=expression, awaitPromise=True, returnByValue=True)
        if 'exceptionDetails' in result:
            raise AssertionError(json.dumps(result['exceptionDetails'], ensure_ascii=True))
        return result.get('result', {}).get('value')

    def screenshot(self, name):
        self.evaluate('document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))')
        data = self.call('Page.captureScreenshot', format='png', captureBeyondViewport=False)
        (QA / name).write_bytes(base64.b64decode(data['data']))
        print(f'Screenshot: .qa/{name}', flush=True)

    def wait_for(self, expression, timeout=12):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if self.evaluate(expression):
                return
            time.sleep(.05)
        raise AssertionError(f'Timed out: {expression}')


def browser_path():
    for candidate in [os.environ.get('CHROME_PATH'), shutil.which('google-chrome'), shutil.which('chromium'),
                      r'C:\Program Files\Google\Chrome\Application\chrome.exe',
                      r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe']:
        if candidate and Path(candidate).is_file():
            return candidate
    raise RuntimeError('Set CHROME_PATH to a Chrome or Edge executable')


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    QA.mkdir(exist_ok=True)
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    profile = QA / f'browser-{uuid.uuid4().hex[:8]}'
    log = (QA / 'browser.log').open('w', encoding='utf-8')
    browser = subprocess.Popen([browser_path(), '--headless=new', '--disable-gpu', '--no-first-run',
                                '--no-default-browser-check', '--disable-background-networking',
                                '--disable-extensions', '--remote-debugging-port=0',
                                f'--user-data-dir={profile}', 'about:blank'], stdout=log, stderr=log,
                               creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
    client = None
    try:
        port_file = profile / 'DevToolsActivePort'
        for _ in range(100):
            if port_file.exists():
                break
            if browser.poll() is not None:
                raise RuntimeError('Browser exited; see .qa/browser.log')
            time.sleep(.1)
        port = port_file.read_text().splitlines()[0]
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/json/list') as response:
            pages = json.load(response)
        client = DevTools(next(page['webSocketDebuggerUrl'] for page in pages if page['type'] == 'page'))
        client.call('Page.enable')
        client.call('Runtime.enable')
        client.call('Log.enable')
        client.call('Emulation.setDeviceMetricsOverride', width=1440, height=1024, deviceScaleFactor=1, mobile=False)
        client.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-reduced-motion', 'value': 'reduce'}])
        # A non-root URL verifies GitHub Pages project-path compatibility too.
        base = f'http://127.0.0.1:{server.server_port}'
        client.call('Page.navigate', url=base + '/Number-Explorer/index.html')
        for _ in range(100):
            if client.evaluate("document.body?.dataset.phase === 'ready' && [...document.images].every(i => i.complete)"):
                break
            time.sleep(.1)
        else:
            client.screenshot('initialization-failure.png')
            state = client.evaluate('({url:location.href,body:document.body.innerText,phase:document.body.dataset.phase})')
            raise AssertionError(f'Activity did not initialize: {state}; errors: {client.errors}')
        client.screenshot('desktop-initial.png')
        print('Running arithmetic, animation, and browser integration tests...', flush=True)
        results = client.evaluate("import('./tests/browser.test.js').then(m => m.runBrowserTests())")
        for result in results:
            print('PASS ' + result, flush=True)
        client.screenshot('desktop-result.png')
        print('PASS ' + client.evaluate("import('./tests/browser.test.js').then(m => m.runVisualRegressions({extended:true}))"), flush=True)
        client.screenshot('large-jump-desktop.png')
        client.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-reduced-motion', 'value': 'no-preference'}])
        client.call('Emulation.setDeviceMetricsOverride', width=1440, height=768, deviceScaleFactor=1, mobile=False)
        print('PASS ' + client.evaluate("import('./tests/browser.test.js').then(m => m.runExampleScrollTest())"), flush=True)
        client.call('Emulation.setDeviceMetricsOverride', width=1440, height=1024, deviceScaleFactor=1, mobile=False)
        print('Checking visible orientation during normal-motion backward jumps...', flush=True)
        client.evaluate("window.motionCheck = import('./tests/browser.test.js').then(m => m.runMotionTest()).then(value => ({value}), error => ({error: error.stack})); null")
        client.wait_for("document.body.dataset.phase === 'face'")
        time.sleep(.9)
        client.screenshot('lesson-turn.png')
        client.wait_for("getComputedStyle(document.querySelector('#jump-guide')).display !== 'none'")
        time.sleep(.4)
        client.screenshot('lesson-jump.png')
        motion = client.evaluate('window.motionCheck')
        assert 'error' not in motion, motion
        print('PASS ' + motion['value'], flush=True)
        client.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-reduced-motion', 'value': 'reduce'}])
        client.evaluate("import('./tests/browser.test.js').then(m => m.prepareReplayTest())")
        client.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-reduced-motion', 'value': 'no-preference'}])
        client.evaluate("window.replayCheck = import('./tests/browser.test.js').then(m => m.runReplayTransitionTest()).then(value => ({value}), error => ({error:error.stack})); null")
        client.wait_for("document.body.dataset.phase === 'start'")
        time.sleep(.2)
        client.screenshot('replay-reappear.png')
        replay = client.evaluate('window.replayCheck')
        assert 'error' not in replay, replay
        print('PASS ' + replay['value'], flush=True)
        client.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-reduced-motion', 'value': 'reduce'}])
        for width, height in [(390, 844), (390, 667), (320, 740), (768, 1024), (1366, 768), (1280, 720)]:
            client.call('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=width < 600)
            client.evaluate("document.querySelector('#reset').click()")
            layout = client.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r({fits:document.documentElement.scrollWidth <= innerWidth, fitsHeight:document.documentElement.scrollHeight <= innerHeight + 1, height:document.documentElement.scrollHeight, stones:document.querySelectorAll('.stone').length}))))")
            assert layout['fits'] and layout['fitsHeight'] and layout['stones'] < 30, f'Layout failed at {width}px: {layout}'
            client.screenshot(f'responsive-{width}.png')
            print(f'PASS {width}px responsive layout and bounded stone DOM', flush=True)
            print(f'PASS {width}x{height}: ' + client.evaluate("import('./tests/browser.test.js').then(m => m.runVisualRegressions())"), flush=True)
            client.screenshot(f'large-jump-{width}x{height}.png')
        client.call('Emulation.setDeviceMetricsOverride', width=390, height=844, deviceScaleFactor=1, mobile=True)
        client.evaluate("document.querySelector('#reset').click()")
        results = client.evaluate("import('./tests/browser.test.js').then(m => m.runBrowserTests())")
        print(f'PASS full suite at mobile width ({len(results)} groups)', flush=True)
        client.screenshot('mobile-result.png')
        client.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-reduced-motion', 'value': 'no-preference'}])
        print('PASS mobile: ' + client.evaluate("import('./tests/browser.test.js').then(m => m.runExampleScrollTest())"), flush=True)
        print('PASS mobile: ' + client.evaluate("import('./tests/browser.test.js').then(m => m.runMotionTest())"), flush=True)
        assert not client.errors, f'Browser runtime errors: {client.errors}'
        (QA / 'results.json').write_text(json.dumps({'passed': results, 'runtime_errors': client.errors}, indent=2), encoding='utf-8')
        print('All checks passed. No browser runtime errors.', flush=True)
    finally:
        if client:
            try:
                client.call('Browser.close')
            except (ConnectionError, OSError):
                pass
            client.socket.close()
        try:
            browser.wait(timeout=5)
        except subprocess.TimeoutExpired:
            browser.terminate()
        server.shutdown()
        server.server_close()
        log.close()


if __name__ == '__main__':
    main()
