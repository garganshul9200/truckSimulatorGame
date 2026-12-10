import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { TruckClassId, TruckCustomisation } from '../data/types';
import { buildTruckModel, BuiltTruck } from '../engine/TruckBuilder';

interface TruckShowcaseCanvasProps {
  truckId: TruckClassId;
  customisation: TruckCustomisation;
  interactive?: boolean;
  cameraOffsetX?: number;
  className?: string;
}

export const TruckShowcaseCanvas: React.FC<TruckShowcaseCanvasProps> = ({
  truckId,
  customisation,
  interactive = true,
  cameraOffsetX = 0,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const truckGroupRef = useRef<BuiltTruck | null>(null);
  const yawRef = useRef(0.62);
  const pitchRef = useRef(0.24);
  const draggingRef = useRef(false);
  const lastPointerRef = useRef({ x: 0, y: 0 });
  const autoRotateRef = useRef(true);

  // Initialize Three.js Studio Scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    // menus don't need full device resolution; keeps phones cool and the battery happy
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c121b');
    scene.fog = new THREE.Fog('#0c121b', 18, 52);
    sceneRef.current = scene;

    // studio reflections: paint, glass and chrome pick up a softbox environment
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.9;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      44,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      120
    );

    // Showroom studio lighting
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.55);
    keyLight.position.set(8, 12, 10);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.left = -9;
    keyLight.shadow.camera.right = 9;
    keyLight.shadow.camera.top = 9;
    keyLight.shadow.camera.bottom = -9;
    keyLight.shadow.bias = -0.0003;
    keyLight.shadow.normalBias = 0.04;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.85);
    rimLight.position.set(-10, 6, -8);
    scene.add(rimLight);

    const amberAccent = new THREE.PointLight(0xf59e0b, 14, 24);
    amberAccent.position.set(-6, 3.5, 6);
    scene.add(amberAccent);

    // Garage turntable platform & subtle industrial grid
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(28, 48),
      new THREE.MeshStandardMaterial({ color: 0x0f1620, roughness: 0.32, metalness: 0.6 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const turntable = new THREE.Mesh(
      new THREE.CylinderGeometry(5.8, 6.2, 0.22, 48),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.45 })
    );
    turntable.position.y = 0.05;
    turntable.receiveShadow = true;
    scene.add(turntable);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(5.85, 0.06, 8, 64),
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.2,
      })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.16;
    scene.add(ring);

    // Industrial hangar pillars in background
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.9, 10, 0.9), pillarMat);
      p.position.set(Math.cos(a) * 16, 5, Math.sin(a) * 16);
      scene.add(p);
    }

    const handleResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', handleResize);

    let rafId = 0;
    let lastT = performance.now();
    const FRAME_MS = 1000 / 40; // 40 fps cap is plenty for a turntable
    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      if (document.hidden) return;
      if (now - lastT < FRAME_MS - 2 && !draggingRef.current) return;
      const dt = Math.min(0.05, (now - lastT) / 1000);
      lastT = now;

      if (autoRotateRef.current && !draggingRef.current) {
        yawRef.current += dt * 0.24;
      }

      if (truckGroupRef.current) {
        // Subtle diesel idle vibration & beacon spin
        truckGroupRef.current.bodyGroup.position.y = Math.sin(now * 0.025) * 0.008;
        if (truckGroupRef.current.beaconLight) {
          truckGroupRef.current.beaconLight.rotation.y += dt * 6;
        }
      }

      const radius = 10.6;
      const cx = Math.sin(yawRef.current) * Math.cos(pitchRef.current) * radius;
      const cy = Math.sin(pitchRef.current) * radius + 1.6;
      const cz = Math.cos(yawRef.current) * Math.cos(pitchRef.current) * radius;

      camera.position.set(cx, cy, cz);
      camera.lookAt(cameraOffsetX, 1.55, 0);
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      envRT.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneRef.current = null;
      truckGroupRef.current = null;
    };
  }, [cameraOffsetX]);

  // Rebuild truck model instantly whenever truck class or any customisation changes
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    if (truckGroupRef.current) {
      scene.remove(truckGroupRef.current.root);
    }

    const built = buildTruckModel(truckId, customisation, {
      withTrailer: false,
      enableSpotLights: false,
    });
    built.root.position.y = 0.16;
    built.headlightCones.forEach((c) => {
      c.visible = true;
    });
    scene.add(built.root);
    truckGroupRef.current = built;
  }, [truckId, customisation]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (!interactive) return;
    draggingRef.current = true;
    autoRotateRef.current = false;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!interactive || !draggingRef.current) return;
    const dx = e.clientX - lastPointerRef.current.x;
    const dy = e.clientY - lastPointerRef.current.y;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    yawRef.current -= dx * 0.0085;
    pitchRef.current = Math.max(0.06, Math.min(0.68, pitchRef.current + dy * 0.006));
  };

  const onPointerUp = () => {
    draggingRef.current = false;
    setTimeout(() => {
      if (!draggingRef.current) autoRotateRef.current = true;
    }, 2800);
  };

  return (
    <div
      ref={containerRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      className={`w-full h-full touch-control ${interactive ? 'cursor-grab active:cursor-grabbing' : ''} ${className}`}
    />
  );
};
