/**
 * Zestaw animacji kończących starcie. Klasa otrzymuje zależności z gry
 * przez konstruktor, więc nie odwołuje się do globalnego stanu modułu.
 */
export const COMBAT_TECHNIQUES = ['wideSlash', 'quickThrust', 'spinningCut', 'pommelStrike', 'shoulderRush'];

/** Losuje 2–3 różne techniki i unika identycznej sekwencji jak w poprzednim starciu. */
export function selectRandomTechniques(random = Math.random, previousKey = null) {
  const draw = () => {
    const pool = [...COMBAT_TECHNIQUES];
    for (let index = pool.length - 1; index > 0; index--) {
      const swap = Math.floor(random() * (index + 1));
      [pool[index], pool[swap]] = [pool[swap], pool[index]];
    }
    const count = 2 + Math.floor(random() * 2);
    const techniques = pool.slice(0, count);
    return { techniques, key: techniques.join('|') };
  };

  let combo = draw();
  for (let attempt = 0; combo.key === previousKey && attempt < 8; attempt++) combo = draw();
  if (combo.key === previousKey) {
    const first = COMBAT_TECHNIQUES.find(name => !combo.techniques.includes(name));
    combo.techniques[combo.techniques.length - 1] = first;
    combo.key = combo.techniques.join('|');
  }
  return combo;
}

export class CombatEffects {
  constructor(dependencies) {
    const {
      THREE, V3, randomBetween, animateProperty, animateOverTime, waitForAnimation,
      ease, S, detachAsDebris, emitBloodParticles, createParticleEmitter, up,
      shake, createGroundPool, restoreFighterPose, flash, G, M, scene, emitImpactBurst, emitImpactSparks,
    } = dependencies;

    this.finishers = {
  async decap(A,V,dir,side){const a=A.userData,v=V.userData;
    await Promise.all([animateProperty(a.arm.rotation,'x',-1.57,.16),animateProperty(a.upper.rotation,'y',1.35,.25)]);S.whoosh(1.3);
    await animateProperty(a.upper.rotation,'y',-1.45,.12,ease.in);
    v.caps.ncU.visible=v.caps.ncH.visible=true;const hp=v.head.getWorldPosition(new V3());
    detachAsDebris(v.head,dir.clone().multiplyScalar(1.8).addScaledVector(side,-1.4).setY(4.2),new V3(randomBetween(-12,12),randomBetween(-12,12),randomBetween(-12,12)),V,.12);
    emitBloodParticles(hp,up,45,4,.8);createParticleEmitter(v.upper,new V3(0,v.neck,0),2.6,75,3.6,V);
    S.slice();S.splat();S.scream(v.w);shake(.3);
    await waitForAnimation(1.1);S.thud();await animateProperty(V.rotation,'x',-1.45,.55,ease.in);S.thud();emitBloodParticles(V.position.clone().addScaledVector(dir,.6).setY(.2),up,15,2,1);createGroundPool(V.position.clone().addScaledVector(dir,.5),.75,2.5);},
  async bisect(A,V,dir,side){const a=A.userData,v=V.userData;
    await Promise.all([animateProperty(a.arm.rotation,'x',-1.0,.16),animateProperty(a.upper.rotation,'y',1.4,.25)]);S.whoosh(1.3);
    await animateProperty(a.upper.rotation,'y',-1.5,.12,ease.in);
    v.caps.wcL.visible=v.caps.wcU.visible=true;const wp=v.upper.getWorldPosition(new V3()).setY(v.waist);
    detachAsDebris(v.upper,dir.clone().multiplyScalar(1.5).addScaledVector(side,-.8).setY(2.3),new V3(randomBetween(-3,3),randomBetween(-6,6),randomBetween(-5,5)),V,.18);
    emitBloodParticles(wp,up,55,4.4,.9);createParticleEmitter(V,new V3(0,v.waist,0),2.8,85,3.2,V);
    S.slice();S.splat(1.3);S.scream(v.w,true);shake(.35);
    await waitForAnimation(1.2);await animateProperty(V.rotation,'x',-1.4,.5,ease.in);S.thud();createGroundPool(V.position.clone().addScaledVector(dir,.4),.8,2.5);},
  async smash(A,V,dir){const a=A.userData,v=V.userData;
    await animateProperty(a.arm.rotation,'x',-3.55,.28);S.grunt(a.w);
    await animateProperty(A.position,'y',.95,.25,ease.out);S.whoosh(.8);
    await Promise.all([animateProperty(A.position,'y',0,.12,ease.in),animateProperty(a.arm.rotation,'x',-.9,.12,ease.in)]);
    S.boom();S.crunch();S.splat(1.6);shake(.7);flash.position.copy(V.position).setY(.6);flash.intensity=7;
    const p0=V.position.clone().setY(.15);await animateProperty(V.scale,'y',.1,.07,ease.in);V.scale.x=V.scale.z=1.55;
    for(let i=0;i<10;i++){const an=i/10*Math.PI*2;emitBloodParticles(p0,new V3(Math.cos(an),.35,Math.sin(an)),13,5.5,.35,1.2);}
    emitBloodParticles(p0,up,40,5,1.1);
    for(let i=0;i<7;i++){const c=new THREE.Mesh(G.box(randomBetween(.05,.12),randomBetween(.05,.12),randomBetween(.05,.12)),i%2?M.gore:(v.w?M.w:M.b));c.castShadow=true;c.position.copy(p0);scene.add(c);
      detachAsDebris(c,new V3(randomBetween(-3,3),randomBetween(2.5,5.5),randomBetween(-3,3)),new V3(randomBetween(-9,9),randomBetween(-9,9),randomBetween(-9,9)),V,.05);}
    createGroundPool(V.position,1.05,1.8);await waitForAnimation(.9);},
  async explode(A,V){const v=V.userData,c=V.position.clone().setY(.65);
    if(A){await animateProperty(A.userData.arm.rotation,'x',-2.7,.3);}
    S.magic();S.rise(v.w);flash.color.setHex(0x30ff90);flash.position.copy(c);
    const p0=V.position.clone();
    await animateOverTime(1.3,k=>{V.position.set(p0.x+randomBetween(-.04,.04)*k,k*1.2,p0.z+randomBetween(-.04,.04)*k);V.scale.setScalar(1+k*.3);V.rotation.x=randomBetween(-.15,.15)*k;flash.intensity=k*5;},ease.io);
    flash.color.setHex(0xff2010);flash.intensity=9;S.boom();S.splat(2);S.crunch();shake(.8);
    const parts=[];V.traverse(o=>{if(o.isMesh&&o.visible)parts.push(o);});
    const cc=V.position.clone().setY(V.position.y+.5);
    for(const o of parts){const wp=o.getWorldPosition(new V3());const d=wp.sub(cc).normalize();detachAsDebris(o,d.multiplyScalar(randomBetween(3,7)).setY(randomBetween(1.5,5)),new V3(randomBetween(-14,14),randomBetween(-14,14),randomBetween(-14,14)),V,.06);}
    emitBloodParticles(cc,up,90,6.5,1.2,1.2);for(let i=0;i<6;i++){const an=randomBetween(6.3);createGroundPool(p0.clone().add(new V3(Math.cos(an),0,Math.sin(an)).multiplyScalar(randomBetween(.3,1.6))),randomBetween(.3,.7),1.5);}
    if(A)restoreFighterPose(A,.3);await waitForAnimation(1.1);},
  async dismember(A,V,dir,side){const a=A.userData,v=V.userData;
    const slash=async(ax,from,to)=>{await Promise.all([animateProperty(a.arm.rotation,'x',ax,.1),animateProperty(a.upper.rotation,'y',from,.14)]);S.whoosh(1.5);await animateProperty(a.upper.rotation,'y',to,.09,ease.in);S.slice();S.splat(.8);};
    await slash(-1.5,1.3,-1.3);
    const sp=v.arm.getWorldPosition(new V3());detachAsDebris(v.arm,side.clone().multiplyScalar(-2.2).setY(2.8),new V3(randomBetween(-10,10),randomBetween(-10,10),randomBetween(-10,10)),V,.1);
    emitBloodParticles(sp,side.clone().negate().setY(.5),30,3.5,.6);createParticleEmitter(v.upper,v.armPos.clone(),2.2,50,2.6,V);S.scream(v.w);
    await slash(-1.57,-1.3,1.3);
    v.caps.ncU.visible=v.caps.ncH.visible=true;const hp=v.head.getWorldPosition(new V3());
    detachAsDebris(v.head,dir.clone().multiplyScalar(1.5).addScaledVector(side,1.3).setY(4.5),new V3(randomBetween(-12,12),randomBetween(-12,12),randomBetween(-12,12)),V,.12);emitBloodParticles(hp,up,40,4,.8);createParticleEmitter(v.upper,new V3(0,v.neck,0),2.2,65,3.5,V);
    await slash(-1.0,1.4,-1.4);
    v.caps.wcL.visible=v.caps.wcU.visible=true;detachAsDebris(v.upper,dir.clone().multiplyScalar(1.6).setY(2),new V3(randomBetween(-4,4),randomBetween(-6,6),randomBetween(-6,6)),V,.18);
    emitBloodParticles(V.position.clone().setY(v.waist),up,50,4.3,.9);createParticleEmitter(V,new V3(0,v.waist,0),2.4,80,3,V);shake(.45);S.splat(1.4);
    await waitForAnimation(.9);await animateProperty(V.rotation,'x',-1.4,.45,ease.in);S.thud();createGroundPool(V.position.clone().addScaledVector(dir,.4),.95,2.5);},
};

    // Osobny, magiczny finał króla. Model zachowuje skalę — znika w błysku,
    // bez efektu pomniejszania figury.
    this.finishKing = async king => {
      const origin = king.position.clone();
      const startRotation = king.rotation.y;
      const center = origin.clone().setY(0.82);
      S.magic();
      S.rise(king.userData.w);
      flash.color.setHex(0x9b6bff);
      flash.position.copy(center);
      flash.intensity = 0;
      emitImpactBurst(center, 0xb58aff, 1.4);
      emitImpactSparks(center, 90);
      shake(0.42);
      await animateOverTime(0.72, progress => {
        king.position.y = origin.y + progress * 0.72;
        king.rotation.y = startRotation + progress * 2.4;
        flash.intensity = Math.sin(progress * Math.PI) * 7;
      }, ease.io);
      flash.color.setHex(0xffc66b);
      flash.position.copy(center).setY(1.15);
      flash.intensity = 8;
      S.boom();
      emitImpactBurst(center, 0xffc66b, 2.4);
      emitImpactSparks(center, 120);
      await waitForAnimation(0.22);
      scene.remove(king);
      flash.intensity = 0;
      flash.color.setHex(0xff2010);
    };
  }
}
