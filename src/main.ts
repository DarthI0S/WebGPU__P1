/// <reference types="@webgpu/types" />
import "./style.css";
import shaderCode from "./shader.wgsl?raw";
import { Camera } from "./camera";
import { mat4 } from "./math";

if (!navigator.gpu) {
  throw new Error("WebGPU not supported");
}

const canvas = document.querySelector("#gfx-main") as HTMLCanvasElement;
if (!canvas) throw new Error("Canvas #gfx-main not found");

const adapter = await navigator.gpu.requestAdapter();
if (!adapter) throw new Error("No GPU adapter found");

const device = await adapter.requestDevice();

const context = canvas.getContext("webgpu");
if (!context) throw new Error("Could not get WebGPU context");

const format = navigator.gpu.getPreferredCanvasFormat();
let depthTexture: GPUTexture | null = null;

function resize() {
  canvas.width = Math.max(1, Math.floor(window.innerWidth * devicePixelRatio));
  canvas.height = Math.max(1, Math.floor(window.innerHeight * devicePixelRatio));

  context.configure({
    device,
    format,
    alphaMode: "premultiplied",
  });

  depthTexture?.destroy();
  depthTexture = device.createTexture({
    size: [canvas.width, canvas.height],
    format: "depth24plus",
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST,
  });
}
resize();
window.addEventListener("resize", resize);

/* INICA LO DEL CUBO */
/* Vertex format: [x, y, z, u, v]   -  6 faces × 2 triangles × 3 vertices = 36 vertices */
const vertices = new Float32Array([
// Front (+Z)
  -1, -1,  1, 0, 1,
  1, -1,  1, 1, 1,
  1,  1,  1, 1, 0,
  -1, -1,  1, 0, 1,
  1,  1,  1, 1, 0,
  -1,  1,  1, 0, 0,

  // Back (-Z)
  1, -1, -1, 0, 1,
  -1, -1, -1, 1, 1,
  -1,  1, -1, 1, 0,
  1, -1, -1, 0, 1,
  -1,  1, -1, 1, 0,
  1,  1, -1, 0, 0,

  // Left (-X)
  -1, -1, -1, 0, 1,
  -1, -1,  1, 1, 1,
  -1,  1,  1, 1, 0,
  -1, -1, -1, 0, 1,
  -1,  1,  1, 1, 0,
  -1,  1, -1, 0, 0,

  // Right (+X)
  1, -1,  1, 0, 1,
  1, -1, -1, 1, 1,
  1,  1, -1, 1, 0,
  1, -1,  1, 0, 1,
  1,  1, -1, 1, 0,
  1,  1,  1, 0, 0,

  // Top (+Y)
  -1,  1,  1, 0, 1,
  1,  1,  1, 1, 1,
  1,  1, -1, 1, 0,
  -1,  1,  1, 0, 1,
  1,  1, -1, 1, 0,
  -1,  1, -1, 0, 0,

  // Bottom (-Y)
  -1, -1, -1, 0, 1,
  1, -1, -1, 1, 1,
  1, -1,  1, 1, 0,
  -1, -1, -1, 0, 1,
  1, -1,  1, 1, 0,
  -1, -1,  1, 0, 0,
]);

const vertexCount = vertices.length / 5;
let vertexBuffer: GPUBuffer | null = null;

const shader = device.createShaderModule({
  label: "Textured Cube Shader",
  code: shaderCode,
});

const pipeline = device.createRenderPipeline({
  label: "Textured Cube Pipeline",
  layout: "auto",
  vertex: {
    module: shader,
    entryPoint: "vs_main",
    buffers: [
      {
        arrayStride: 5 * 4, // x,y,z,u,v
        attributes: [
          { shaderLocation: 0, offset: 0, format: "float32x3" },     // position
          { shaderLocation: 1, offset: 3 * 4, format: "float32x2" }, // uv
        ],
      },
    ],
  },
  fragment: {
    module: shader,
    entryPoint: "fs_main",
    targets: [{ format }],
  },
  primitive: {
    topology: "triangle-list",
    cullMode: "back",
  },
  depthStencil: {
    format: "depth24plus",
    depthWriteEnabled: true,
    depthCompare: "less",
  },
});

async function loadTextureOrCheckerboard(url: string): Promise<GPUTexture> {
  try {
    const res = await fetch(url);
    // if (!res.ok) throw new Error(HTTP ${res.status} for ${url});

    const blob = await res.blob();
    const image = await createImageBitmap(blob, { colorSpaceConversion: "none" });

    const tex = device.createTexture({
      size: [image.width, image.height, 1],
      format: "rgba8unorm",
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT, // safe, avoids Dawn validation issues
    });


    device.queue.copyExternalImageToTexture(
      { source: image },
      { texture: tex },
      [image.width, image.height]
    );

    return tex;
  } catch (err) {
    console.warn("Texture load failed, using checkerboard fallback:", err);

    const w = 128;
    const h = 128;
    const data = new Uint8Array(w * h * 4);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const checker = ((x >> 4) & 1) ^ ((y >> 4) & 1);
        const c = checker ? 230 : 35;
        data[i + 0] = c;
        data[i + 1] = c;
        data[i + 2] = c;
        data[i + 3] = 255;
      }
    }

    const tex = device.createTexture({
      size: [w, h, 1],
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });

    // 128 * 4 = 512 (multiple of 256, valid bytesPerRow)
    device.queue.writeTexture(
      { texture: tex },
      data,
      { bytesPerRow: w * 4, rowsPerImage: h },
      [w, h, 1]
    );

    return tex;
  }
}

const sampler = device.createSampler({
  magFilter: "linear",
  minFilter: "linear",
  addressModeU: "repeat",
  addressModeV: "repeat",
});

const camera = new Camera();
const keys = new Set<string>();

window.addEventListener("keydown", (e) => keys.add(e.key));
window.addEventListener("keydown", (e) => {
  if (e.key ==="n") {
    crear();
  }
});
window.addEventListener("keyup", (e) => keys.delete(e.key));

/* LISTENER CREAR */
const textures = await Promise.all([
  loadTextureOrCheckerboard("/textures/da.png"),
  loadTextureOrCheckerboard("/textures/di.png"),
  loadTextureOrCheckerboard("/textures/crate.png"),
]);

const modelState: {
  tx: number; ty: number; tz: number;
  rx: number; ry: number; rz: number;
  vx: number; vy: number; vz: number;
  uniform: GPUBuffer;
  bindGroup: GPUBindGroup;
}[] = [];


function crear() {

  let nuevo: { tx: number; ty: number; tz: number };
  do{
    nuevo = {
      tx: Math.random() * (13 - (-13)) -13, //-13 y 13
      ty: Math.random() * (6 - (-6)) -6, //-6 y 6
      tz: Math.random() * (-4 - (-12)) - 12,
    };
  }while(
    modelState.some(c=> 
      Math.abs(c.tx - nuevo.tx) < 2 &&
      Math.abs(c.ty - nuevo.ty) < 2 &&
      Math.abs(c.tz - nuevo.tz) < 2 
    )
  );

  const uniform = device.createBuffer({
    size: 64,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  const aca = Math.floor(Math.random() * 3);
  const tex = textures[aca];

  const bindGroupLocal = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: uniform } },
      { binding: 1, resource: sampler },
      { binding: 2, resource: tex.createView() },
    ],
  });

  modelState.push({
    tx: nuevo.tx,
    ty: nuevo.ty,
    tz: nuevo.tz,

    rx: Math.random() *10,
    ry: Math.random() *10,
    rz: Math.random() *10,

    vx: Math.random() * 2 - 1,
    vy: Math.random() * 2 - 1,
    vz: Math.random() * 2 - 1,
    uniform,
    bindGroup: bindGroupLocal,
  });

  
  if (!vertexBuffer) {
    vertexBuffer = device.createBuffer({
      size: vertices.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(vertexBuffer, 0, vertices);
  }
}


/* FUNCION MAIN */
let lastTime = performance.now();
function frame(now: number) {
  console.log(modelState.length);
  const dt = Math.min(0.033, (now - lastTime) / 1000);
  lastTime = now;

  camera.update(keys, dt);

  const aspect = canvas.width / canvas.height;
  const proj = mat4.perspective((60 * Math.PI) / 100, aspect, 0.1, 100.0);
  const view = camera.getViewMatrix();

  
  const vp = mat4.multiply(proj, view);

  const encoder = device.createCommandEncoder();
  const pass = encoder.beginRenderPass({
    colorAttachments: [
      {
        view: context.getCurrentTexture().createView(),
        clearValue: { r: 0.06, g: 0.08, b: 0.12, a: 1.0 },
        loadOp: "clear",
        storeOp: "store",
      },
    ],
    depthStencilAttachment: {
      view: depthTexture!.createView(),
      depthClearValue: 1.0,
      depthLoadOp: "clear",
      depthStoreOp: "store",
    },
  });

  pass.setPipeline(pipeline);

  if (vertexBuffer) {
    pass.setVertexBuffer(0, vertexBuffer); 
    
    for (const c of modelState) {
      c.rx += c.vx * dt;
      c.ry += c.vy * dt;
      c.rz += c.vz * dt;

      const T = mat4.translation(c.tx, c.ty, c.tz);
      const Rx = mat4.rotationX(c.rx);
      const Ry = mat4.rotationY(c.ry);

      const R = mat4.multiply(Ry, Rx);
      const model = mat4.multiply(T, R);

      const mvp = mat4.multiply(vp, model);
      device.queue.writeBuffer(c.uniform, 0, mvp);
      pass.setBindGroup(0, c.bindGroup);
      pass.draw(vertexCount);
    }
  }
  
  
  pass.end();

  device.queue.submit([encoder.finish()]);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);