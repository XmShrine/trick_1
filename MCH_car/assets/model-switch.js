// Use the viewer's existing Three.js classes and environment for both models.
async function loadBottle({Group, Mesh, Geometry, Attribute, Standard, Physical, TextureLoader, srgb}, signal) {
    const response = await fetch(new URL('./carrot.glb?full', import.meta.url), {signal});
    if (!response.ok) throw Error('Model HTTP ' + response.status);
    const data = await response.arrayBuffer();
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
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
            vec3 eye = normalize(vViewPosition);
            vec3 reflected = reflect(-eye, normal);
            float edge = pow(1.0 - abs(dot(eye,normal)), 3.0);
            // Two vertical softboxes and a short overhead strip.
            float leftPanel = (1.0-smoothstep(.095,.14,abs(reflected.x+.82)))
                            * (1.0-smoothstep(.55,.66,abs(reflected.y-.18)));
            float rightPanel = (1.0-smoothstep(.032,.068,abs(reflected.x-.93)))
                             * (1.0-smoothstep(.41,.54,abs(reflected.y-.14)));
            float strip = (1.0-smoothstep(.04,.08,abs(reflected.y-.84)))
                        * (1.0-smoothstep(.37,.47,abs(reflected.x+.22)));
            float softbox = (.39*leftPanel+.64*rightPanel+.38*strip)*smoothstep(-.12,.12,reflected.z);
            float spec = clamp(max(max(outgoingLight.r,outgoingLight.g),outgoingLight.b)-1.6,0.,1.);
            float shine = clamp(softbox+spec*.36,0.,1.);
            outgoingLight = mix(vec3(.044,.045,.04),vec3(2.8),shine);
            diffuseColor.a = clamp(.094+.51*edge+.72*shine,0.,.98);
            #include <opaque_fragment>
        `);
    };
    const materials = {
        'Clear PET': pet,
        'Porcelain white HDPE': new Standard({color:0xeff4f9, roughness:.28}),
        'Golden infusion': new Physical({color:0xffd26c, roughness:.055, transmission:.92,
            ior:1.346, thickness:.32, attenuationColor:0xffbb3d, attenuationDistance:.44}),
        'CO2': new Standard({color:0xffeabe, roughness:.06, transparent:true, opacity:.42, depthWrite:false}),
        '切面': new Standard({color:0xd7b473, roughness:.46}),
        '浸渍外皮': new Standard({color:0x512609, roughness:.46}),
        '亮膜彩印': new Standard({map:label, alphaTest:.5, roughness:.52, side:2, envMapIntensity:.36})
    };
    // The original carrot pieces have no UVs. Use object-space grain.
    for (const key of ['切面','浸渍外皮']) {
        materials[key].onBeforeCompile = shader => {
            shader.vertexShader = 'varying vec3 localPoint;\n' + shader.vertexShader.replace(
                '#include <begin_vertex>', '#include <begin_vertex>\nlocalPoint = position;');
            shader.fragmentShader = 'varying vec3 localPoint;\n' + shader.fragmentShader.replace(
                '#include <color_fragment>', `#include <color_fragment>
                vec3 p = localPoint * 83.;
                float grain = dot(sin(p + sin(p.yzx*2.3)),cos(p.zxy*.63));
                diffuseColor.rgb *= .91 + .095*grain + .06*sin(length(p.xz)*2. + grain);
                `);
        };
    }
    const bottle = new Group();
    bottle.scale.setScalar(.85 / .036);
    bottle.rotation.y = -.22;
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
    const controller = new AbortController();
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
        try {
            modern = await loadBottle(three, controller.signal);
            if (controller.signal.aborted) return disposeModern();
            if (selected === 'new') {
                status.textContent = '';
                show(modern);
            }
        } catch (error) {
            if (controller.signal.aborted) return;
            console.error(error);
            if (selected === 'new') {
                select('old');
                status.textContent = '新版加载失败，点「新版」重试';
            }
        } finally {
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
        controller.abort();
        panel.remove();
        show(legacy);
        disposeModern();
    };
}
