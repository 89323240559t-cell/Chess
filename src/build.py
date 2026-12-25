import base64,subprocess
D='/home/claude/deps/node_modules/'
chess=subprocess.run([D+'.bin/esbuild',D+'chess.js/dist/esm/chess.js','--bundle','--format=iife','--global-name=ChessLib','--minify'],capture_output=True,text=True,check=True).stdout
sfjs=open(D+'stockfish/bin/stockfish-19-lite-single.js').read()
wasm=base64.b64encode(open(D+'stockfish/bin/stockfish-19-lite-single.wasm','rb').read()).decode()
assert '</script' not in sfjs.lower() and '</script' not in chess.lower()
h=open('index.html').read()
h=h.replace('<!--CHESS-->','<script>/*! chess.js 1.4.0, BSD-2-Clause, (c) Jeff Hlywa */\n'+chess+'</script>')
h=h.replace('<!--ENGINE-->','<!-- Stockfish.js 19, GPLv3, source: https://github.com/nmrugg/stockfish.js ; license https://www.gnu.org/licenses/gpl-3.0.html -->\n<script type="text/plain" id="sf-js">'+sfjs+'</script>\n<script type="text/plain" id="sf-wasm">'+wasm+'</script>')
h=h.replace('/*VISION*/',open('vision.js').read()).replace('/*APP*/',open('app.js').read())
tfjs=open(D+'@tensorflow/tfjs/dist/tf.min.js').read()
assert '</script' not in tfjs.lower()
m='<script>/*! TensorFlow.js 4.22.0, Apache-2.0 */\n'+tfjs+'</script>\n<!-- модели: github.com/Pbatch/CameraChessWeb, коммит 40df7d5~1, AGPL-3.0 -->\n'
for n,d in [('pieces','480M_pieces_float16'),('xc','480L_xcorners_float16')]:
    p='/home/claude/ccw_old/public/'+d+'/'
    m+=f'<script type="application/json" id="{n}-json">'+open(p+'model.json').read()+'</script>\n'
    m+=f'<script type="text/plain" id="{n}-bin">'+base64.b64encode(open(p+'group1-shard1of1.bin','rb').read()).decode()+'</script>\n'
h=h.replace('<!--BRAIN-->',m)
h=h.replace('/*BRAIN*/',open('brain.js').read()+open('board.js').read())
open('GeminiChessVision.html','w').write(h)
