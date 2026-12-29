import * as T from "three";
import { MeshSurfaceSampler } from "three/addons/math/MeshSurfaceSampler.js";
import type { SceneObject } from "@/config/amphibious/scene";
import { patchPerimeterFade } from "./boundary";

export function cloud(geometry: T.BufferGeometry, settings: SceneObject["particles"]) {
  const material = new T.ShaderMaterial({
    vertexColors: geometry.hasAttribute("color"),
    transparent: true,
    depthWrite: false,
    uniforms: {
      tint: { value: new T.Color(settings.color) }, size: { value: settings.size },
      time: { value: 0 }, scatter: { value: 0 }, emphasis: { value: 1 },
      density: { value: settings.density }, foliage: { value: 1 }, bloom: { value: 0 },
      canopyGrowth: { value: 1 }, foliageScale: { value: 1 }, swim: { value: 0 },
      opacity: { value: 1 },
    },
    vertexShader: `
      uniform float size,time,scatter,density,foliage,bloom,canopyGrowth,foliageScale,swim;
      varying float shade,depth;
      varying vec3 ink;
      void main(){
        vec3 p=position;
        float n=fract(sin(dot(p,vec3(13.1,47.7,79.3)))*43758.54);
        float leaf=smoothstep(4.0,8.0,p.y*foliageScale);
        if(n>density || (leaf>.45 && n>foliage)){
          gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=0.; return;
        }
        p+=scatter*vec3(sin(n*91.),cos(n*37.),sin(n*53.));
        p*=mix(1.,canopyGrowth,leaf);
        p.z+=swim*sin(time*6.+p.x*2.5)*smoothstep(.05,.75,-p.x);
        p.x+=sin(time*.68+p.y+n)*.09*leaf;
        vec4 mv=modelViewMatrix*vec4(p,1.);
        depth=-mv.z;
        gl_Position=projectionMatrix*mv;
        gl_PointSize=clamp(size*(.58+n*.92)*34./max(4.,depth),.75,7.);
        shade=(.45+.55*n)*(.79+.21*leaf);
        ink=mix(vec3(1.),vec3(1.,.83,.68),leaf*bloom*step(.92,n));
        #ifdef USE_COLOR
          ink*=color;
        #endif
      }`,
    fragmentShader: `
      uniform vec3 tint;
      uniform float emphasis,opacity;
      varying float shade,depth;
      varying vec3 ink;
      void main(){
        float edge=1.-smoothstep(.12,.5,length(gl_PointCoord-.5));
        float halo=1.-smoothstep(.0,.5,length(gl_PointCoord-.5));
        vec3 color=tint*ink*emphasis*(.9+.25*halo);
        gl_FragColor=vec4(color,edge*shade*exp(-depth*.012)*opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  patchPerimeterFade(material);
  return new T.Points(geometry, material);
}

export function procedural(kind: SceneObject["kind"]) {
  const values: number[] = [];
  let seed = 41;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  function tube(points: number[][], width: number, count: number) {
    const curve = new T.CatmullRomCurve3(points.map(([x, y, z]) => new T.Vector3(x, y, z)));
    for (let i = 0; i < count; i++) {
      const t = random(), p = curve.getPoint(t), a = random() * Math.PI * 2;
      const direction = curve.getTangent(t);
      const side = new T.Vector3().crossVectors(direction, Math.abs(direction.y) > .95 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0)).normalize();
      const normal = new T.Vector3().crossVectors(direction, side);
      const radius = width * (1 - .92 * t) * (.82 + random() * .33);
      p.addScaledVector(side, Math.sin(a) * radius).addScaledVector(normal, Math.cos(a) * radius);
      values.push(p.x, p.y, p.z);
    }
  }
  function cluster(x: number, y: number, z: number, sx: number, sy: number, sz: number, count: number) {
    for (let i = 0; i < count; i++) {
      const a = random() * Math.PI * 2, h = random() * 2 - 1;
      const r = Math.cbrt(random()), ring = Math.sqrt(1 - h * h);
      values.push(x + sx * r * ring * Math.cos(a), y + sy * r * h, z + sz * r * ring * Math.sin(a));
    }
  }
  if (kind === "tree" || kind === "plant") {
    tube([[0, -1, 0], [-.18, 2.3, .2], [.27, 5.7, -.1], [-.18, 9, 0], [.8, 12.4, -.4]], .93, 7800);
    for (let branch = 0; branch < 13; branch++) {
      const a = branch * 2.4, x = Math.cos(a), z = Math.sin(a);
      const distance = 2.1 + random() * 3.6;
      tube([[0, 1.9 - random(), 0], [x * .84, .7, z * .84], [x * distance * .56, -.46, z * distance * .56], [x * distance, -.81, z * distance]], .24 + random() * .29, 1000);
      const y = 5.1 + branch * .37;
      const reach = 4.9 + random() * 2.1 - branch * .18;
      tube([[0, y, 0], [x * 1.4, y + 1.25, z * 1.4], [x * reach * .72, y + 2.1, z * reach * .72], [x * reach, y + 3, z * reach]], .32, 1050);
      for (let twig = 0; twig < 4; twig++) {
        const t = .46 + twig * .16, angle = a + (random() - .5) * 1.1;
        const tx = Math.cos(angle) * (reach * t + 1.4), tz = Math.sin(angle) * (reach * t + 1.4);
        const ty = y + 1.3 + t * 2.6 + random();
        tube([[x * reach * t, y + t * 2.3, z * reach * t], [tx * .9, ty - .35, tz * .9], [tx, ty, tz]], .09, 220);
        cluster(tx, ty, tz, 1.1 + random(), .4 + random() * .45, .9 + random(), 710);
      }
    }
    if (kind === "plant") {
      for (let i = 0; i < values.length; i++) values[i] *= i % 3 === 1 ? .23 : .29;
    }
  } else if (kind === "fish") {
    cluster(0, 0, 0, .67, .25, .16, 720);
    cluster(-.65, .16, 0, .27, .15, .04, 120);
    cluster(-.65, -.16, 0, .27, .15, .04, 120);
  } else {
    const radius = kind === "seed" ? .095 : .22;
    cluster(0, 0, 0, radius, radius * 1.15, radius, 400);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(values, 3));
  return geometry;
}

export function sampleMesh(mesh: T.Mesh, count: number) {
  const sampler = new MeshSurfaceSampler(mesh).build();
  const positions = new Float32Array(count * 3);
  const triangles: { vertices: [number, number, number]; weights: T.Vector3 }[] = [];
  const point = new T.Vector3();
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
  const position = mesh.geometry.getAttribute("position");
  const index = mesh.geometry.index;
  if ("isSkinnedMesh" in mesh) {
    // Pick faces by area and keep the barycentric coordinates for skinning.
    const areas: number[] = [];
    let area = 0;
    const face = new T.Triangle();
    for (let i = 0; i < (index?.count ?? position.count); i += 3) {
      face.setFromAttributeAndIndices(position as T.BufferAttribute, index?.getX(i) ?? i, index?.getX(i + 1) ?? i + 1, index?.getX(i + 2) ?? i + 2);
      areas.push(area += face.getArea());
    }
    for (let i = 0; i < count; i++) {
      const target = Math.random() * area;
      let low = 0, high = areas.length - 1;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (target < areas[mid]) high = mid;
        else low = mid + 1;
      }
      const first = low * 3, root = Math.sqrt(Math.random()), split = Math.random();
      triangles.push({
        vertices: [0, 1, 2].map(offset => index?.getX(first + offset) ?? first + offset) as [number, number, number],
        weights: new T.Vector3(1 - root, root * split, root * (1 - split)),
      });
    }
  } else {
    for (let i = 0; i < count; i++) {
      sampler.sample(point);
      point.toArray(positions, i * 3);
    }
  }
  const geometry = new T.BufferGeometry();
  const attribute = new T.BufferAttribute(positions, 3);
  geometry.setAttribute("position", attribute);
  const update = triangles.length ? () => {
    triangles.forEach(({ vertices, weights }, i) => {
      mesh.getVertexPosition(vertices[0], a).multiplyScalar(weights.x)
        .addScaledVector(mesh.getVertexPosition(vertices[1], b), weights.y)
        .addScaledVector(mesh.getVertexPosition(vertices[2], c), weights.z)
        .toArray(positions, i * 3);
    });
    attribute.needsUpdate = true;
  } : undefined;
  update?.();
  return { geometry, update };
}
