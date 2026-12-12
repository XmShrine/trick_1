import {prepareMotion} from './bottle-motion.js';
// Use the viewer's existing Three.js classes and environment for both models.
async function loadBottle({Group, Mesh, Geometry, Attribute, Standard, Physical, TextureLoader, srgb}, signal, progress) {
    const shadows = fetch(new URL('./carrot-ao.bin',import.meta.url),{signal})
        .then(r => r.ok ? r.arrayBuffer() : null).catch(() => null);
    const response = await fetch(new URL('./carrot.glb?full', import.meta.url), {signal});
    if (!response.ok) throw Error('Model HTTP ' + response.status);
    // Transfer the full GLB, keeping one buffer for all geometry views.
    const lengthHint = Number(response.headers.get('Content-Length'));
    let data;
    if (response.body && lengthHint === 14806920 && !response.headers.get('Content-Encoding')) {
        const bytes = new Uint8Array(lengthHint);
        const reader = response.body.getReader();
        let count = 0;
        while (true) {
            const {value, done} = await reader.read();
            if (done) break;
            bytes.set(value, count);
            count += value.length;
            progress(Math.floor(count * 100 / lengthHint));
        }
        if (count !== lengthHint) throw Error('Incomplete bottle');
        data = bytes.buffer;
    } else {
        data = await response.arrayBuffer();
    }
    const lighting = await shadows;
    const ao = new Uint8Array(lighting);
    let offsetAO = 0;
    // This Blender export has 202 separate nodes, packed float attributes and an embedded PNG.
    const length = new DataView(data).getUint32(12, true);
    const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, length)));
    const start = 28 + length;
    function attribute(index) {
        const a = doc.accessors[index], view = doc.bufferViews[a.bufferView];
        const Type = {5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array}[a.componentType];
        const size = {SCALAR: 1, VEC2: 2, VEC3: 3}[a.type];
        const offset = start + (view.byteOffset || 0) + (a.byteOffset || 0);
        return new Attribute(new Type(data, offset, a.count * size), size);
    }
    const image = doc.images[0], view = doc.bufferViews[image.bufferView];
    const url = URL.createObjectURL(new Blob([new Uint8Array(data, start + view.byteOffset, view.byteLength)], {type:image.mimeType}));
    let label;
    try {
        label = await new TextureLoader().loadAsync(url);
    } finally {
        URL.revokeObjectURL(url);
    }
    label.flipY = false;
    label.colorSpace = srgb;
    label.anisotropy = 4;
    // Thin PET reflects the studio over the liquid. Keeping this pass transparent
    // lets the refractive liquid remain visible through both walls of the bottle.
    const pet = new Standard({roughness:.075, transparent:true, depthWrite:false, fog:false});
    pet.onBeforeCompile = shader => {
        shader.fragmentShader = `
            // Trace the camera reflection to rectangular lights in the original
            // Blender studio, in bottle-radius units. The lights face the bottle.
            float panel(vec3 origin,vec3 ray,vec3 center,vec2 halfSize) {
                vec3 axis = normalize(center-vec3(0.,2.06,0.));
                vec3 right = normalize(cross(vec3(0.,1.,0.),axis));
                vec3 up = cross(axis,right);
                float t = dot(center-origin,axis)/max(.001,dot(ray,axis));
                vec3 q = origin+t*ray-center;
                vec2 d = abs(vec2(dot(q,right),dot(q,up)))-halfSize;
                return 1.-smoothstep(-.065,.105,max(d.x,d.y));
            }
        ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
            vec3 eye = normalize(vViewPosition);
            vec3 ray = inverseTransformDirection(reflect(-eye,normal),viewMatrix);
            vec3 origin = (cameraPosition - transpose(mat3(viewMatrix))*vViewPosition)/.85;
            mat3 studio = mat3(.857,0.,.515, 0.,1.,0., -.515,0.,.857);
            origin = studio*origin;
            ray = studio*ray;
            float light = panel(origin,ray,vec3(-4.,5.,3.),vec2(.75,2.))
                + panel(origin,ray,vec3(3.8,4.,-1.8),vec2(.36,2.5))
                + panel(origin,ray,vec3(-1.,6.,-4.),vec2(2.,1.5))
                + panel(origin,ray,vec3(1.,6.,4.),vec2(.5,.275));
            float rim = pow(1.-clamp(dot(eye,normal),0.,1.),3.);
            float shine = clamp(light*.91 + .14*max(0.,outgoingLight.r-1.6),0.,1.);
            outgoingLight = mix(vec3(.048,.044,.041),vec3(4.2),shine);
            diffuseColor.a = clamp(.07+.68*rim+.92*shine,0.,.99);
            #include <opaque_fragment>
        `);
    };
    const materials = {
        'Clear PET': pet,
        'Porcelain white HDPE': new Standard({color:0xeff4f9, roughness:.28}),
        'Golden infusion': new Physical({color:0xffebc7, roughness:.055, transmission:.92,
            ior:1.346, thickness:.39, attenuationColor:0xffbb3d, attenuationDistance:.71}),
        'CO2': new Standard({color:0xffeabe, roughness:.06, transparent:true, opacity:.28, depthWrite:false}),
        '切面': new Standard({color:0xd4bc91, roughness:.46}),
        '浸渍外皮': new Standard({color:0x582d11, roughness:.46}),
        '亮膜彩印': new Standard({map:label, alphaTest:.5, roughness:.36, side:2, envMapIntensity:.13, color:0xdfcbb9})
    };
    materials.CO2.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
            float f = pow(1.-abs(dot(normal,normalize(vViewPosition))),1.7);
            float spec = smoothstep(.97,1.,dot(normal,normalize(vec3(-.35,.54,.8))));
            diffuseColor.a = min(1.,.035+.69*f+spec);
            outgoingLight = vec3(.085,.048,.012)+vec3(3.)*spec;
            #include <opaque_fragment>
        `);
    };
    // The original carrot pieces have no UVs. Use object-space grain.
    for (const key of ['切面','浸渍外皮']) {
        materials[key].onBeforeCompile = shader => {
            shader.vertexShader = 'attribute float openness; varying float visibilityAO; varying vec3 localPoint;\n' + shader.vertexShader.replace(
                '#include <begin_vertex>', '#include <begin_vertex>\nlocalPoint = position; visibilityAO = openness;');
            shader.fragmentShader = 'varying float visibilityAO; varying vec3 localPoint;\n' + shader.fragmentShader.replace(
                '#include <color_fragment>', `#include <color_fragment>
                vec3 p = localPoint * 83.;
                float grain = dot(sin(p + sin(p.yzx*2.3)),cos(p.zxy*.63));
                diffuseColor.rgb *= mix(.24,1.,visibilityAO*visibilityAO);\n                diffuseColor.rgb *= .91 + .095*grain + .06*sin(length(p.xz)*2. + grain);
                `);
        };
    }
    const bottle = new Group();
    bottle.scale.setScalar(.85 / .036);
    bottle.rotation.y = .18;
    for (const node of doc.nodes) {
        const group = new Group();
        group.name = node.name;
        if (node.translation) group.position.fromArray(node.translation);
        if (node.rotation) group.quaternion.fromArray(node.rotation);
        if (node.scale) group.scale.fromArray(node.scale);
        bottle.add(group);
        for (const part of doc.meshes[node.mesh].primitives) {
            const geometry = new Geometry();
            const attrs = part.attributes;
            geometry.setAttribute('position', attribute(attrs.POSITION));
            geometry.setAttribute('normal', attribute(attrs.NORMAL));
            if (attrs.TEXCOORD_0 != null) geometry.setAttribute('uv', attribute(attrs.TEXCOORD_0));
            geometry.setIndex(attribute(part.indices));
            const name = doc.materials[part.material].name;
            if (name === '切面' || name === '浸渍外皮') {
                const count = geometry.attributes.position.count;
                const values = ao.length === 21600 ? ao.subarray(offsetAO,offsetAO+count) : new Uint8Array(count).fill(255);
                offsetAO += count;
                geometry.setAttribute('openness', new Attribute(values,1,true));
            }
            const mesh = new Mesh(geometry, materials[name]);
            mesh.renderOrder = {'Golden infusion':1, CO2:2, 'Clear PET':4}[name] || 0;
            mesh.castShadow = mesh.receiveShadow = !mesh.material.transparent && name !== 'Golden infusion';
            group.add(mesh);
        }
    }
    // Soft contact shadow from the underside of the bottle.
    const ground = new Geometry();
    ground.setAttribute('position', new Attribute(new Float32Array([
        -1.55,0,-1.55, -1.55,0,1.55, 1.55,0,1.55, 1.55,0,-1.55
    ]),3));
    ground.setAttribute('uv', new Attribute(new Float32Array([0,0,0,1,1,1,1,0]),2));
    ground.setIndex([0,1,2,0,2,3]);
    ground.computeVertexNormals();
    const shade = new Standard({color:0x190f08, transparent:true, depthWrite:false});
    shade.onBeforeCompile = shader => {
        shader.defines.USE_UV = 1;
        // Keep the contact shadow on the table while the bottle rocks.
        shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
            vec4 floorPoint = modelMatrix * vec4(transformed, 1.);
            floorPoint.y = .003;
            vec4 mvPosition = viewMatrix * floorPoint;
            gl_Position = projectionMatrix * mvPosition;
        `);
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
            float radius = length(vUv - .5);
            diffuseColor.a = .46*(1.-smoothstep(.21,.32,radius))+.33*(1.-smoothstep(.13,.49,radius));
            #include <opaque_fragment>
        `);
    };
    const shadow = new Mesh(ground,shade);
    shadow.scale.setScalar(.036);
    shadow.position.y = .00012;
    shadow.raycast = () => {};
    bottle.add(shadow);
    bottle.userData.moveContents = prepareMotion(bottle);
    return bottle;
}

export function mountSwitch(viewer, legacy, show, three) {
    const panel = document.createElement('div');
    panel.className = 'bottle-picker';
    panel.innerHTML = `<div role="group" aria-label="胡萝卜酒模型">
        <button type="button" data-version="new">新版</button>
        <button type="button" data-version="old">旧版</button>
    </div><span role="status"></span>`;
    viewer.after(panel);
    const status = panel.querySelector('span');
    let controller = new AbortController();
    let disposed = false;
    let initial = true;
    let percent = 0;
    function progress(value) {
        if (value === percent) return;
        percent = value;
        if (selected === 'new') status.textContent = value === 100 ? '正在绘制新版…' : `正在加载新版 ${value}%`;
    }
    let modern, loading = false, selected;
    async function select(version) {
        selected = version;
        for (const button of panel.querySelectorAll('button')) {
            button.setAttribute('aria-pressed', button.dataset.version === version);
        }
        status.textContent = '';
        if (version === 'old') return show(legacy);
        if (modern) return show(modern);
        status.textContent = '正在加载新版…';
        if (loading) return;
        loading = true;
        controller = new AbortController();
        const remaining = initial ? Math.max(0, 55500 - performance.now()) : 55000;
        initial = false;
        percent = 0;
        const timeout = setTimeout(() => controller.abort(), remaining);
        try {
            modern = await loadBottle(three, controller.signal, progress);
            if (disposed) return disposeModern();
            if (selected === 'new') {
                status.textContent = '';
                show(modern);
            }
        } catch (error) {
            if (disposed) return;
            console.error(error);
            if (selected === 'new') {
                select('old');
                status.textContent = '新版加载失败，点「新版」重试';
            }
        } finally {
            clearTimeout(timeout);
            loading = false;
        }
    }
    function disposeModern() {
        modern?.traverse(mesh => {
            mesh.geometry?.dispose();
            mesh.material?.map?.dispose();
            mesh.material?.bumpMap?.dispose();
            mesh.material?.dispose();
        });
    }
    panel.onclick = event => {
        if (event.target.dataset.version) select(event.target.dataset.version);
    };
    select('new');
    return () => {
        disposed = true;
        controller.abort();
        panel.remove();
        show(legacy);
        disposeModern();
    };
}
