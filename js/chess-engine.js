/**
 * Silnik reguł szachowych. Funkcje są czyste względem interfejsu Three.js:
 * otrzymują pozycję i zwracają nowe dane, nie dotykając DOM ani sceny 3D.
 */
const VAL={p:100,n:320,b:330,r:500,q:900,k:0};
const isWhitePiece=p=>p===p.toUpperCase();
const KN=[[1,2],[2,1],[-1,2],[-2,1],[1,-2],[2,-1],[-1,-2],[-2,-1]];
const KG=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
const RD=[[1,0],[-1,0],[0,1],[0,-1]],BD=[[1,1],[1,-1],[-1,1],[-1,-1]];
const PROMOS=['q','r','b','n'];
/** Buduje początkową pozycję wraz z prawami roszady i polem en passant. */
function createInitialPosition(){const b=Array(64).fill(null);'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'.split('/').forEach((row,i)=>{let f=0;for(const ch of row){if(/\d/.test(ch))f+=+ch;else{b[(7-i)*8+f]=ch;f++;}}});return{b,turn:'w',cr:{K:1,Q:1,k:1,q:1},ep:-1,half:0};}
/** Sprawdza, czy wskazane pole jest atakowane przez wybraną stronę. */
function isSquareAttacked(b,sq,byW){
  const f=sq&7,r=sq>>3,pr=byW?r-1:r+1,pp=byW?'P':'p';
  if(pr>=0&&pr<8){if(f>0&&b[pr*8+f-1]===pp)return true;if(f<7&&b[pr*8+f+1]===pp)return true;}
  const N=byW?'N':'n',K=byW?'K':'k',R=byW?'R':'r',B=byW?'B':'b',Q=byW?'Q':'q';
  for(const[df,dr]of KN){const x=f+df,y=r+dr;if(x>=0&&x<8&&y>=0&&y<8&&b[y*8+x]===N)return true;}
  for(const[df,dr]of KG){const x=f+df,y=r+dr;if(x>=0&&x<8&&y>=0&&y<8&&b[y*8+x]===K)return true;}
  for(const[df,dr]of RD){let x=f+df,y=r+dr;while(x>=0&&x<8&&y>=0&&y<8){const p=b[y*8+x];if(p){if(p===R||p===Q)return true;break;}x+=df;y+=dr;}}
  for(const[df,dr]of BD){let x=f+df,y=r+dr;while(x>=0&&x<8&&y>=0&&y<8){const p=b[y*8+x];if(p){if(p===B||p===Q)return true;break;}x+=df;y+=dr;}}
  return false;
}
/** Generuje kandydatów ruchów bez filtrowania odsłonięcia własnego króla. */
function generatePseudoLegalMoves(s){
  const b=s.b,w=s.turn==='w',out=[];
  const own=p=>p&&isWhitePiece(p)===w,enemy=p=>p&&isWhitePiece(p)!==w;
  for(let sq=0;sq<64;sq++){
    const p=b[sq];if(!own(p))continue;
    const t=p.toLowerCase(),f=sq&7,r=sq>>3;
    const add=(to,ex)=>out.push(Object.assign({from:sq,to,p,cap:b[to],capSq:b[to]?to:-1},ex));
    const addPromo=to=>{for(const promo of PROMOS)add(to,{promo});};
    if(t==='p'){
      const d=w?1:-1,r1=r+d,last=w?7:0;
      if(r1<0||r1>7)continue;
      if(!b[r1*8+f]){if(r1===last)addPromo(r1*8+f);else add(r1*8+f);const r2=r+2*d;if(r===(w?1:6)&&!b[r2*8+f])add(r2*8+f,{dbl:1});}
      for(const df of[-1,1]){const x=f+df;if(x<0||x>7)continue;const to=r1*8+x;
        if(enemy(b[to])){if(r1===last)addPromo(to);else add(to);}
        else if(to===s.ep)add(to,{epc:1,cap:w?'p':'P',capSq:r*8+x});}
    }else if(t==='n'||t==='k'){
      for(const[df,dr]of(t==='n'?KN:KG)){const x=f+df,y=r+dr;if(x<0||x>7||y<0||y>7)continue;const to=y*8+x;if(!own(b[to]))add(to);}
      if(t==='k'){const c=s.cr,base=w?0:56,opp=!w;
        if(sq===base+4&&!isSquareAttacked(b,sq,opp)){
          if((w?c.K:c.k)&&!b[base+5]&&!b[base+6]&&b[base+7]===(w?'R':'r')&&!isSquareAttacked(b,base+5,opp)&&!isSquareAttacked(b,base+6,opp))add(base+6,{castle:'K'});
          if((w?c.Q:c.q)&&!b[base+3]&&!b[base+2]&&!b[base+1]&&b[base]===(w?'R':'r')&&!isSquareAttacked(b,base+3,opp)&&!isSquareAttacked(b,base+2,opp))add(base+2,{castle:'Q'});
        }}
    }else{
      const dirs=t==='r'?RD:t==='b'?BD:RD.concat(BD);
      for(const[df,dr]of dirs){let x=f+df,y=r+dr;while(x>=0&&x<8&&y>=0&&y<8){const to=y*8+x;if(own(b[to]))break;add(to);if(b[to])break;x+=df;y+=dr;}}
    }
  }
  return out;
}
/** Zwraca nową pozycję po wykonaniu ruchu, aktualizując roszadę i en passant. */
function applyMove(s,m){
  const b=s.b.slice(),w=s.turn==='w';
  b[m.to]=m.promo?(w?m.promo.toUpperCase():m.promo):m.p;b[m.from]=null;
  if(m.epc)b[m.capSq]=null;
  if(m.castle){const base=w?0:56;if(m.castle==='K'){b[base+5]=b[base+7];b[base+7]=null;}else{b[base+3]=b[base];b[base]=null;}}
  const cr={...s.cr};
  if(m.p==='K'){cr.K=0;cr.Q=0;}if(m.p==='k'){cr.k=0;cr.q=0;}
  for(const q of[m.from,m.to]){if(q===0)cr.Q=0;if(q===7)cr.K=0;if(q===56)cr.q=0;if(q===63)cr.k=0;}
  return{b,turn:w?'b':'w',cr,ep:m.dbl?(m.from+m.to)/2:-1,half:(m.p.toLowerCase()==='p'||m.cap)?0:s.half+1};
}
const findKingSquare=(b,w)=>b.indexOf(w?'K':'k');
const doesMoveLeaveKingSafe=(s,m)=>{const n=applyMove(s,m),w=s.turn==='w';return!isSquareAttacked(n.b,findKingSquare(n.b,w),!w);};
/** Odrzuca ruchy, po których własny król pozostaje pod szachem. */
const generateLegalMoves=s=>generatePseudoLegalMoves(s).filter(m=>doesMoveLeaveKingSafe(s,m));
const isKingInCheck=s=>{const w=s.turn==='w';return isSquareAttacked(s.b,findKingSquare(s.b,w),!w);};
function evaluatePositionForWhite(b){let v=0;for(let i=0;i<64;i++){const p=b[i];if(!p)continue;const t=p.toLowerCase(),w=isWhitePiece(p),f=i&7,r=i>>3;let x=VAL[t];
  const cen=(3.5-Math.abs(f-3.5))+(3.5-Math.abs(r-3.5));
  if(t==='n'||t==='b')x+=cen*6;else if(t==='q')x+=cen*2;else if(t==='p')x+=(w?r-1:6-r)*8+(f>1&&f<6?cen*3:0);else if(t==='k')x+=w?(r===0?15:-r*12):(r===7?15:-(7-r)*12);
  v+=w?x:-x;}return v;}
const scoreMoveForOrdering=m=>(m.cap?VAL[m.cap.toLowerCase()]*10-VAL[m.p.toLowerCase()]+10:0)+(m.promo?VAL[m.promo]:0);
const compareMovePriority=(a,b)=>scoreMoveForOrdering(b)-scoreMoveForOrdering(a);
function quiescenceSearch(s,a,bt,d){const st=evaluatePositionForWhite(s.b)*(s.turn==='w'?1:-1);if(st>=bt)return st;if(st>a)a=st;if(d>3)return a;
  const ms=generatePseudoLegalMoves(s).filter(m=>m.cap).sort(compareMovePriority);
  for(const m of ms){if(!doesMoveLeaveKingSafe(s,m))continue;const v=-quiescenceSearch(applyMove(s,m),-bt,-a,d+1);if(v>=bt)return v;if(v>a)a=v;}return a;}
/** Przeszukuje drzewo ruchów algorytmem negamax z alfa-beta. */
function negamaxSearch(s,d,a,bt,ply){if(d===0)return quiescenceSearch(s,a,bt,0);const ms=generateLegalMoves(s);if(!ms.length)return isKingInCheck(s)?-100000+ply:0;if(s.half>=100)return 0;
  ms.sort(compareMovePriority);let best=-1e9;for(const m of ms){const v=-negamaxSearch(applyMove(s,m),d-1,-bt,-a,ply+1);if(v>best)best=v;if(v>a)a=v;if(a>=bt)break;}return best;}
/**
 * Poziomy trudności komputera.
 * depth – głębokość analizy (półruchy), noise – losowy szum oceny w centypionach (im większy, tym częstsze pomyłki),
 * think – ile sekund komputer co najmniej „myśli” (żeby gracz widział namysł), timeBudget – trudny pogłębia analizę,
 * dopóki starcza czasu.
 */
const LEVELS={
  easy:{depth:2,noise:160,think:[1.2,2.2]},
  normal:{depth:3,noise:40,think:[1.8,3]},
  hard:{depth:4,noise:8,think:[2.4,4],timeBudget:3},
};
/** Ocenia ruchy z korzenia na głębokości `depth`; zwraca listę [ruch, ocena]. */
function scoreRootMoves(s,ms,depth){let a=-1e9;const out=[];
  for(const m of ms){const v=-negamaxSearch(applyMove(s,m),depth-1,-1e9,-a,1);out.push([m,v]);if(v>a)a=v;}
  return out;}
/**
 * Wybiera ruch komputera. options: liczba (głębokość) albo { depth, noise, timeBudget } — np. LEVELS.hard.
 * Z timeBudget analiza pogłębia się o półruch, dopóki poprzednia iteracja zmieściła się w budżecie.
 */
function chooseComputerMove(s,options=4){
  const {depth,noise=14,timeBudget=0}=typeof options==='number'?{depth:options}:options;
  let ms=generateLegalMoves(s).sort(compareMovePriority);if(!ms.length)return null;
  const start=Date.now();let scored=scoreRootMoves(s,ms,depth);
  for(let d=depth+1;timeBudget&&d<=depth+2;d++){
    const used=(Date.now()-start)/1000;if(used*8>timeBudget)break; // kolejny poziom trwa zwykle kilka razy dłużej (na telefonie odpada sam)
    ms=scored.sort((x,y)=>y[1]-x[1]).map(([m])=>m);scored=scoreRootMoves(s,ms,d);}
  let best=scored[0][0],bv=-1e9;
  for(const [m,v] of scored){const r=v+(Math.random()-.5)*2*noise;if(r>bv){bv=r;best=m;}}
  return best;}

/** Klucz pozycji do wykrywania powtórzeń (układ, strona, roszady, en passant). */
const positionKey=s=>s.b.map(p=>p||'.').join('')+s.turn+(s.cr.K?'K':'')+(s.cr.Q?'Q':'')+(s.cr.k?'k':'')+(s.cr.q?'q':'')+s.ep;
/** Brak materiału do mata: K–K, K+lekka–K, K+G–K+G z gońcami na polach tego samego koloru. */
function isInsufficientMaterial(b){
  const rest=[];for(let i=0;i<64;i++){const p=b[i];if(p&&p.toLowerCase()!=='k')rest.push([p.toLowerCase(),i]);}
  if(rest.length===0)return true;
  if(rest.length===1)return rest[0][0]==='b'||rest[0][0]==='n';
  if(rest.every(([t])=>t==='b')){const c=rest.map(([,i])=>((i&7)+(i>>3))%2);return c.every(x=>x===c[0]);}
  return false;
}
export { LEVELS, positionKey, isInsufficientMaterial, createInitialPosition, generateLegalMoves, applyMove, findKingSquare, isKingInCheck, chooseComputerMove };
