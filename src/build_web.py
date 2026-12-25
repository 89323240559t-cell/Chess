import subprocess,hashlib,json,os,shutil
D='/home/claude/deps/node_modules/'
M='/home/claude/ccw_old/public/'
out='web'; shutil.rmtree(out,ignore_errors=True); os.makedirs(out+'/assets')
chess=subprocess.run([D+'.bin/esbuild',D+'chess.js/dist/esm/chess.js','--bundle','--format=iife','--global-name=ChessLib','--minify'],capture_output=True,check=True).stdout
def rd(p): return open(p,'rb').read()
app=('\n'.join(open(f).read() for f in ['vision.js','brain.js','board.js','app.js'])).encode()
items=[ # имя, данные, подпись, доп. поля
 ('chess.js',b'/*! chess.js 1.4.0, BSD-2-Clause, (c) Jeff Hlywa */\n'+chess,'правила',{'run':1}),
 ('tf.js',b'/*! TensorFlow.js 4.22.0, Apache-2.0 */\n'+rd(D+'@tensorflow/tfjs/dist/tf.min.js'),'нейросеть',{'run':1}),
 ('stockfish.js',rd(D+'stockfish/bin/stockfish-19-lite-single.js'),'движок',{'id':'sf-js'}),
 ('stockfish.wasm',rd(D+'stockfish/bin/stockfish-19-lite-single.wasm'),'движок',{'id':'sf-wasm','binary':1}),
]
for n,d,l in [('pieces','480M_pieces_float16','модель фигур'),('xc','480L_xcorners_float16','модель доски')]:
    items.append((n+'.json',rd(M+d+'/model.json'),l,{'id':n+'-json'}))
    items.append((n+'.bin',rd(M+d+'/group1-shard1of1.bin'),l,{'id':n+'-bin','binary':1}))
items.append(('app.js',app,'приложение',{'run':1}))
files=[];h=hashlib.sha256()
for name,data,label,extra in items:
    open(out+'/assets/'+name,'wb').write(data); h.update(data)
    files.append(dict(url='assets/'+name+'?h='+hashlib.sha256(data).hexdigest()[:8],size=len(data),label=label,**extra))
loader=open('loader.js').read().replace('/*MANIFEST*/',json.dumps({'version':h.hexdigest()[:10],'files':files},ensure_ascii=False))
p=open('index.web.html').read()
p=p.replace("script-src 'unsafe-inline'","script-src 'self' 'unsafe-inline'").replace('connect-src https://api.groq.com',"connect-src 'self' https://api.groq.com")
p=p.replace('Загрузка приложения (15 МБ)… подождите','Загрузка…').replace('<!--BOOT-->','')
p=p[:p.index('<!--CHESS-->')]+'<!-- Stockfish.js 19 (GPLv3): github.com/nmrugg/stockfish.js; модели (AGPL-3.0): github.com/Pbatch/CameraChessWeb -->\n<script>\n'+loader+'</script>\n</body>\n</html>\n'
open(out+'/index.html','w').write(p)
print(sum(f['size'] for f in files))
