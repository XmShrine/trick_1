// Time is in seconds. The GLB stores meshes in bottle-radius units, scaled to metres.
const unit = .036;
const {sin, cos, exp, PI, abs} = Math;
function smooth(a,b,x) {
    const v = Math.min(1,Math.max(0,(x-a)/(b-a)));
    return v*v*(3-2*v);
}

export function prepareMotion(bottle) {
    const liquid = bottle.children.find(o => o.name.startsWith('弯月面')).children[0];
    const slope = {value: [0,0]};
    // Move only the top band. Keep the base seated, and tilt the surface normals
    // with the wave so highlights and transmission follow the changing level.
    liquid.material.onBeforeCompile = shader => {
        shader.uniforms.waveSlope = slope;
        shader.vertexShader = 'uniform vec2 waveSlope;\n' + shader.vertexShader
            .replace('#include <beginnormal_vertex>', `
                #include <beginnormal_vertex>
                float surfaceBand = smoothstep(.91,1.36,position.y);
                objectNormal.xz -= waveSlope * objectNormal.y * surfaceBand;
            `)
            .replace('#include <begin_vertex>', `
                #include <begin_vertex>
                transformed.y += dot(position.xz,waveSlope)*surfaceBand;
            `);
    };
    const contents = bottle.children.filter(o => /^(气泡|胡萝卜 )/.test(o.name)).map((o,i) => ({
        o, bubble:o.name.startsWith('气泡'), home:o.position.clone(), rest:o.quaternion.clone(),
        phase:i*2.39996, buoyancy:smooth(.45,1.28,o.position.y/unit)
    }));
    // Only the upper two layers have room to move between shakes.
    const free = contents.filter(piece => !piece.bubble && piece.home.y > .78*unit);
    return (sx,sz,swirl,clock = null,idle = false) => {
        slope.value[0] = sx;
        slope.value[1] = sz;
        for (const {o,bubble,home,rest,phase,buoyancy} of (idle ? free : contents)) {
            const drift = swirl*(.5+.5*sin(phase));
            const angle = bubble ? drift*.16 : drift*.035*buoyancy;
            const x = home.x*cos(angle)-home.z*sin(angle);
            const z = home.z*cos(angle)+home.x*sin(angle);
            const elevation = sx*x+sz*z;
            o.position.set(x,home.y+elevation*(bubble ? 1 : .42*buoyancy),z);
            if (!bubble) {
                o.quaternion.copy(rest);
                if (clock !== null && home.y > .78*unit) {
                    // A shared slow current plus small, out-of-phase buoyant motion.
                    // Drift along the wall so the outer pieces stay inside the bottle.
                    const freedom = smooth(.78,1.22,home.y/unit);
                    const t = clock*(1.22+.19*cos(phase)) + phase;
                    const heave = .72*sin(t)+.28*sin(t*1.61+phase);
                    const arc = freedom*(.025*sin(.83*clock)+.012*cos(.73*t));
                    o.position.x = x*cos(arc)-z*sin(arc);
                    o.position.z = z*cos(arc)+x*sin(arc);
                    o.position.y += unit*freedom*(.006+.031*heave);
                    o.rotateX(freedom*.042*cos(t+.5));
                    o.rotateZ(freedom*.034*sin(.79*t));
                }
                if (buoyancy) {
                    o.rotateX(buoyancy*(drift*.08-sz*.4));
                    o.rotateZ(buoyancy*(sx*.4+drift*.06));
                }
            }
        }
    };
}

// Separate from the classic animation. The motion state is released on every switch.
export function createMotion({bottle,root,camera,controls,sprite,flash,images,sound,reduced,CanvasTexture,srgb}) {
    const contents = bottle.userData.moveContents;
    const material = sprite.material;
    const original = material.map;
    const axis = root.position.clone();
    const position = root.position.clone();
    const frame = document.createElement('canvas');
    frame.width = frame.height = 512;
    const ctx = frame.getContext('2d');
    const card = new CanvasTexture(frame);
    card.colorSpace = srgb;
    let start = -Infinity, previous = -1, last, revealed = false, active = false;
    let turn = 0, sign = 1, floatTime = 0;
    function reveal() {
        const ready = images.filter(t => t.image?.width);
        if (!ready.length) return;
        const choices = ready.length > 1 ? ready.filter(t => t !== last) : ready;
        last = choices[Math.floor(Math.random()*choices.length)];
        ctx.clearRect(0,0,512,512);
        ctx.save();
        ctx.shadowColor = 'rgba(44,22,8,.33)';
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 9;
        ctx.fillStyle = '#fffaf0';
        ctx.beginPath();
        ctx.roundRect(22,18,468,468,42);
        ctx.fill();
        ctx.restore();
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(34,30,444,444,32);
        ctx.clip();
        ctx.drawImage(last.image,34,30,444,444);
        ctx.restore();
        card.needsUpdate = true;
        material.map = card;
        material.toneMapped = false;
        material.needsUpdate = true;
        revealed = true;
        sound('reveal');
    }
    function reset() {
        root.position.set(0,0,0);
        root.rotation.set(0,0,0);
        contents(0,0,0);
        sprite.visible = false;
        material.opacity = material.rotation = flash.intensity = 0;
        controls.autoRotateSpeed = .26;
        active = false;
    }
    function trigger(now) {
        if (active) return;
        start = now;
        active = true;
        revealed = false;
        sign *= -1;
        turn = Math.atan2(camera.position.x,camera.position.z)-root.parent.rotation.y;
        axis.set(sin(turn),0,cos(turn));
        sound('rattle');
    }
    function tick(now) {
        const dt = previous < 0 ? 0 : Math.min(.05,now-previous);
        previous = now;
        if (!reduced) floatTime += dt;
        if (active) {
            const t = now-start;
            if (t >= 2.5) reset();
            else {
                const rock = reduced ? 0 : sign*.155*sin(20*t)*exp(-3.2*t)*smooth(0,.065,t)*(1-smooth(1,1.28,t));
                root.quaternion.setFromAxisAngle(axis,rock);
                // Roll over the bottom edge, lifting the centre instead of tipping through the table.
                const dx = .44*sin(rock);
                root.position.set(dx*cos(turn),.67*abs(sin(rock)),-dx*sin(turn));
                const wave = reduced ? 0 : sign*exp(-1.95*t)*smooth(0,.09,t)*(1-smooth(1.7,2.35,t));
                const tilt = -.76*rock + .15*wave*sin(13.5*t-.8);
                const side = .038*wave*sin(9*t);
                const a = turn-bottle.rotation.y;
                contents(tilt*cos(a)+side*sin(a),-tilt*sin(a)+side*cos(a),wave*sin(11*t),reduced ? null : floatTime);
                controls.autoRotateSpeed = .26*smooth(1.85,2.5,t);
                const u = t-(reduced ? .06 : .31);
                if (u >= 0 && u < 1.95 && !revealed) reveal();
                if (revealed) {
                    const enter = smooth(0,.34,u), leave = smooth(1.51,2.02,u);
                    const pop = reduced ? 1 : enter+.085*sin(PI*smooth(.18,.58,u))-.19*leave;
                    const lift = reduced ? 1.73 : 1.04+.69*enter+.058*sin(4.8*u)+.28*leave;
                    // Place the reveal on the camera-facing side even after a full orbit.
                    const az = Math.atan2(camera.position.x,camera.position.z)-root.parent.rotation.y;
                    position.set(.66*sin(az),lift,.66*cos(az));
                    sprite.position.copy(position);
                    sprite.scale.setScalar(1.18*pop);
                    sprite.scale.z = 1;
                    sprite.visible = leave < 1;
                    material.opacity = smooth(0,.16,u)*(1-leave);
                    material.rotation = reduced ? 0 : sign*(.19*(1-enter)+.048*cos(4*u)-.13*leave);
                    flash.intensity = reduced ? 0 : 1.9*sin(PI*smooth(0,.62,u));
                }
            }
        }
        if (!active && !reduced) contents(0,0,0,floatTime,true);
        controls.update(dt);
    }
    return {trigger,tick,dispose() {
        reset();
        material.map = original;
        material.toneMapped = true;
        material.needsUpdate = true;
        card.dispose();
    }};
}
