import {plugInGait, readViconCSV, readTheiaCSV, createTheiaProfile} from "./motion-data.js";

// ==========================================
// 1. THREE.JS IMPORTIEREN
// ==========================================

import * as THREE from "three";

import { OrbitControls } from
    "three/addons/controls/OrbitControls.js";

const $ = id => document.getElementById(id);


// ==========================================
// 2. 3D-SZENE UND KAMERA
// ==========================================

const viewer = $("viewer");

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf7f9fc);

const camera = new THREE.PerspectiveCamera(
    45, 1, 1, 1000000
);

camera.up.set(0, 0, 1);

const renderer = new THREE.WebGLRenderer({
    antialias: true
});

renderer.setPixelRatio(
    Math.min(window.devicePixelRatio, 2)
);

viewer.appendChild(renderer.domElement);

const controls = new OrbitControls(
    camera, renderer.domElement
);

controls.enableDamping = true;

const grid = new THREE.GridHelper(
    4000, 20, 0x9caabd, 0xdce3eb
);

grid.rotation.x = Math.PI / 2;

scene.add(grid);

const axes = new THREE.AxesHelper(500);
scene.add(axes);

camera.position.set(3000, 3000, 1600);
controls.target.set(0, 0, 900);
controls.update();

function resize() {

    const width = viewer.clientWidth;
    const height = viewer.clientHeight;

    renderer.setSize(width, height);

    camera.aspect = width / height;
    camera.updateProjectionMatrix();
}

new ResizeObserver(resize).observe(viewer);

resize();


// ==========================================
// 3. MARKERPROFILE
// ==========================================

let profile = plugInGait;


// ==========================================
// 4. DATENSPEICHER
// ==========================================

let frames = [];
let markerNames = [];
let frequency = 200;

let currentFrame = 0;
let startFrame = 0;
let activeTheia = false;
let playing = false;
let playbackPosition = 0;
let lastTime = null;

const bounds = new THREE.Box3();


// ==========================================
// 5. CSV EINLESEN
// ==========================================

// ==========================================
// 6. 3D-MODELLE ERSTELLEN
// ==========================================

function createModel(color) {

    const group = new THREE.Group();

    const markers = new THREE.Group();

    const skeleton = new THREE.Group();

    group.add(markers, skeleton);

    scene.add(group);

    return {

        group,
        markers,
        skeleton,

        markerObjects: {},
        lineObjects: [],

        markerMaterial:
            new THREE.MeshBasicMaterial({ color }),

        lineMaterial:
            new THREE.LineBasicMaterial({ color })
    };
}

const originalModel = createModel(0x718096);

const variationModel = createModel(0x168bd2);

const markerGeometry =
    new THREE.SphereGeometry(12, 12, 8);

function prepareModel(model) {

    model.markers.clear();

    for (const line of model.lineObjects) {
        line.geometry.dispose();
    }

    model.skeleton.clear();

    model.markerObjects = {};
    model.lineObjects = [];

    for (const name of markerNames) {

        const marker = new THREE.Mesh(
            markerGeometry,
            model.markerMaterial
        );

        model.markers.add(marker);

        model.markerObjects[name] = marker;
    }

    for (const connection of profile.connections) {

        const geometry = new THREE.BufferGeometry();

        geometry.setAttribute(
            "position",
            new THREE.BufferAttribute(
                new Float32Array(6), 3
            )
        );

        const line = new THREE.Line(
            geometry,
            model.lineMaterial
        );

        line.frustumCulled = false;

        model.skeleton.add(line);

        model.lineObjects.push(line);
    }
}


// ==========================================
// 7. SEGMENTAUSWAHL
// ==========================================

function markerVisible(name) {

    const selected = [
        ...document.querySelectorAll(".segment:checked")
    ].map(element => element.value);

    return selected.some(segment =>
        profile.segments[segment].includes(name)
    );
}

function updateModel(model, positions) {

    for (const name of markerNames) {

        const marker = model.markerObjects[name];

        const position = positions[name];

        marker.visible =
            Boolean(position) && markerVisible(name);

        if (position) {
            marker.position.copy(position);
        }
    }

    profile.connections.forEach((connection, i) => {

        const [a, b] = connection;

        const p1 = positions[a];
        const p2 = positions[b];

        const line = model.lineObjects[i];

        line.visible = Boolean(
            p1 && p2 &&
            markerVisible(a) &&
            markerVisible(b)
        );

        if (!line.visible) return;

        const attribute =
            line.geometry.attributes.position;

        attribute.setXYZ(0, p1.x, p1.y, p1.z);
        attribute.setXYZ(1, p2.x, p2.y, p2.z);

        attribute.needsUpdate = true;
    });

    model.markers.visible = $("showMarkers").checked;

    model.skeleton.visible = $("showSkeleton").checked;
}


// ==========================================
// 8. DYNAMISCHE BEWEGUNGSVARIATION
// ==========================================

function createVariation(positions) {

    const result = {};

    // Originalkoordinaten kopieren
    for (const name in positions) {
        result[name] = positions[name].clone();
    }

    if (activeTheia) {
        const pivot = positions.pelvis_4X4;
        const left = positions.l_thigh_4X4;
        const right = positions.r_thigh_4X4;
        if (!pivot || !left || !right) return null;
        const lateral = left.clone().sub(right);
        lateral.z = 0;
        if (lateral.lengthSq() < 1e-6) return null;
        lateral.normalize();
        const up = new THREE.Vector3(0, 0, 1);
        // Right-handed anatomical convention: left cross up = forward.
        const forward = lateral.clone().cross(up).normalize();
        const a = THREE.MathUtils.degToRad(Number($("lateral").value));
        const b = THREE.MathUtils.degToRad(Number($("forward").value));
        const shift = Number($("shift").value);
        for (const name of [...profile.segments.head, ...profile.segments.trunk, ...profile.segments.arms]) {
            if (!result[name]) continue;
            result[name].sub(pivot)
                .applyAxisAngle(forward, -a)
                .applyAxisAngle(lateral, b)
                .add(pivot).addScaledVector(lateral, shift);
        }
        return result;
    }

    const lasi = positions.LASI;
    const rasi = positions.RASI;
    const lpsi = positions.LPSI;
    const rpsi = positions.RPSI;

    if (!lasi || !rasi || !lpsi || !rpsi) {
        return null;
    }

    // Mittelpunkt der vier Beckenmarker
    const pivot = lasi.clone()
        .add(rasi)
        .add(lpsi)
        .add(rpsi)
        .multiplyScalar(0.25);

    // Horizontale Links-Rechts-Achse
    const lateralAxis = lasi.clone().sub(rasi);

    lateralAxis.z = 0;

    if (lateralAxis.lengthSq() < 0.000001) {
        return null;
    }

    lateralAxis.normalize();

    // Vorderseite des Beckens
    const anterior = lasi.clone()
        .add(rasi)
        .multiplyScalar(0.5);

    const posterior = lpsi.clone()
        .add(rpsi)
        .multiplyScalar(0.5);

    const forwardAxis = anterior.sub(posterior);

    forwardAxis.z = 0;

    // Achsen orthogonal zueinander machen
    forwardAxis.addScaledVector(
        lateralAxis,
        -forwardAxis.dot(lateralAxis)
    );

    if (forwardAxis.lengthSq() < 0.000001) {
        return null;
    }

    forwardAxis.normalize();

    const lateralAngle = THREE.MathUtils.degToRad(
        Number($("lateral").value)
    );

    const forwardAngle = THREE.MathUtils.degToRad(
        Number($("forward").value)
    );

    const shift = Number($("shift").value);

    // Positive Vorneigung in Richtung Beckenfront
    const up = new THREE.Vector3(0, 0, 1);

    const forwardSign = Math.sign(
        lateralAxis.clone()
            .cross(up)
            .dot(forwardAxis)
    );

    const lateralSign = Math.sign(
        forwardAxis.clone()
            .cross(up)
            .dot(lateralAxis)
    );

    // Nur Oberkörper, Kopf und Arme verändern
    const upperBody = [
        ...profile.segments.head,
        ...profile.segments.trunk,
        ...profile.segments.arms
    ];

    for (const name of upperBody) {

        if (!result[name]) continue;

        result[name]

            // Ursprung zum Becken verschieben
            .sub(pivot)

            // Laterale Neigung
            .applyAxisAngle(
                forwardAxis,
                lateralAngle * lateralSign
            )

            // Vorneigung
            .applyAxisAngle(
                lateralAxis,
                forwardAngle * forwardSign
            )

            // Zurück in das globale System
            .add(pivot)

            // Laterale Verschiebung
            .addScaledVector(lateralAxis, shift);
    }

    return result;
}


// ==========================================
// 9. FRAME DARSTELLEN
// ==========================================

function showFrame(index) {

    if (!frames.length) return;

    currentFrame = Math.max(
        0,
        Math.min(index, frames.length - 1)
    );

    const frame = frames[currentFrame];

    updateModel(
        originalModel,
        frame.positions
    );

    originalModel.group.visible =
        $("showOriginal").checked;

    const variationEnabled =
        $("showVariation").checked;

    variationModel.group.visible = false;

    if (variationEnabled) {

        const variation = createVariation(
            frame.positions
        );

        if (variation) {

            updateModel(
                variationModel,
                variation
            );

            variationModel.group.visible = true;
        }
    }

    $("qualityInfo").textContent = Object.keys(frame.positions).length + " / " + markerNames.length + (activeTheia ? " Segmentursprünge" : " Marker") + " verfügbar";
    $("timeline").value = currentFrame;

    $("currentTime").textContent =
        (currentFrame / frequency).toFixed(3) + " s";

    $("frameInfo").textContent =
        "Frame " + frame.number +
        " · " + (currentFrame + 1) +
        " / " + frames.length;
}


// ==========================================
// 10. KAMERA EINMALIG AUSRICHTEN
// ==========================================

function fitCamera() {

    if (bounds.isEmpty()) return;

    const center = bounds.getCenter(
        new THREE.Vector3()
    );

    const size = bounds.getSize(
        new THREE.Vector3()
    );

    const distance = Math.max(
        size.x, size.y, size.z, 500
    ) * 2;

    controls.target.copy(center);

    camera.position.copy(center).add(
        new THREE.Vector3(
            distance,
            distance,
            distance * 0.2
        )
    );

    camera.near = Math.max(distance / 10000, 0.1);
    camera.far = distance * 100;

    camera.updateProjectionMatrix();

    controls.update();
}


// ==========================================
// 11. DATEI-UPLOAD
// ==========================================

$("fileInput").addEventListener(
    "change",
    async event => {

        const file = event.target.files[0];

        if (!file) return;

        playing = false;

        try {

            const text = await file.text();

            const selectedSystem = $("markerSystem").value;

// Dateiformat automatisch erkennen
const isTheia =
    selectedSystem === "theia" ||
    (
        selectedSystem === "auto" &&
        !/^\s*"?trajectories"?\s*(?:[,;\t]|$)/im.test(text) &&
        /^\s*"?model outputs"?\s*(?:[,;\t]|$)/im.test(text)
    );

console.log("Gewähltes System:", selectedSystem);
console.log("Theia erkannt:", isTheia);

const data = isTheia
    ? readTheiaCSV(text)
    : readViconCSV(text);

activeTheia = isTheia;
frames = data.frames;
markerNames = data.markerNames;
frequency = data.frequency;

profile = isTheia
    ? createTheiaProfile(markerNames)
    : plugInGait;

$("showVariation").checked = false;

for (const id of [
    "lateral",
    "forward",
    "shift",
    "resetVariation",
    "showVariation"
]) {
    $(id).disabled = false;
}

            prepareModel(originalModel);
            prepareModel(variationModel);

            bounds.makeEmpty();

            for (const frame of frames) {

                for (const point of Object.values(
                    frame.positions
                )) {

                    bounds.expandByPoint(point);
                }
            }

            const center = bounds.getCenter(
                new THREE.Vector3()
            );

            const size = bounds.getSize(
                new THREE.Vector3()
            );

            grid.position.set(
                center.x,
                center.y,
                bounds.isEmpty() ? 0 : bounds.min.z
            );

            grid.scale.setScalar(
                Math.max(size.x, size.y, 2000) / 2000
            );

            currentFrame = 0;
            playbackPosition = 0;
            lastTime = null;

            $("timeline").max = frames.length - 1;

            $("totalTime").textContent =
                ((frames.length - 1) / frequency)
                    .toFixed(3) + " s";

            $("dataInfo").textContent = [
                file.name,
                profile.name,
                frames.length + " Frames",
                markerNames.length + (isTheia ? " Segmentursprünge" : " Marker"),
                frequency + " Hz"
            ].join("\n");

            $("dataInfo").style.whiteSpace = "pre-line";

            fitCamera();

startFrame = Math.max(0, frames.findIndex(frame => Object.keys(frame.positions).length > 0));
if (isTheia) {
    let best = -1;
    frames.forEach((frame, i) => {
        const count = Object.keys(frame.positions).length;
        if (count > best) { best = count; startFrame = i; }
    });
    console.log("Theia: Startframe", frames[startFrame].number, "gültige Segmente", best);
}
showFrame(startFrame);

playbackPosition = currentFrame;

        } catch (error) {

            $("dataInfo").textContent =
                "Fehler: " + error.message;

            console.error(error);
        }
    }
);


// ==========================================
// 12. WIEDERGABESTEUERUNG
// ==========================================

$("play").onclick = () => {

    if (!frames.length) return;

    if (currentFrame >= frames.length - 1) {
        currentFrame = startFrame;
    }

    playbackPosition = currentFrame;
    lastTime = null;
    playing = true;
};

$("pause").onclick = () => {
    playing = false;
};

$("restart").onclick = () => {

    playing = false;
    playbackPosition = startFrame;

    showFrame(startFrame);
};

$("previous").onclick = () => {

    playing = false;

    showFrame(currentFrame - 1);
};

$("next").onclick = () => {

    playing = false;

    showFrame(currentFrame + 1);
};

$("timeline").oninput = event => {

    playing = false;

    showFrame(Number(event.target.value));
};

$("resetCamera").onclick = fitCamera;


// ==========================================
// 13. DARSTELLUNGSOPTIONEN
// ==========================================

for (const id of [
    "showOriginal",
    "showVariation",
    "showMarkers",
    "showSkeleton"
]) {

    $(id).onchange = () => showFrame(currentFrame);
}

$("showGrid").onchange = () => {

    grid.visible = $("showGrid").checked;

    axes.visible = $("showGrid").checked;
};

document.querySelectorAll(".segment")
    .forEach(element => {

        element.onchange = () =>
            showFrame(currentFrame);
    });


// ==========================================
// 14. VARIATIONSREGLER
// ==========================================

function updateVariation() {

    $("lateralValue").textContent =
        $("lateral").value + "°";

    $("forwardValue").textContent =
        $("forward").value + "°";

    $("shiftValue").textContent =
        $("shift").value + " mm";

    showFrame(currentFrame);
}

for (const id of ["lateral", "forward", "shift"]) {

    $(id).oninput = () => {

        $("showVariation").checked = true;

        updateVariation();
    };
}

$("resetVariation").onclick = () => {

    $("lateral").value = 0;
    $("forward").value = 0;
    $("shift").value = 0;

    updateVariation();
};


// ==========================================
// 15. KONTINUIERLICHE ANIMATION
// ==========================================

function animate(time) {

    requestAnimationFrame(animate);

    if (playing && frames.length) {

        if (lastTime !== null) {

            const delta = Math.min(
                (time - lastTime) / 1000,
                0.1
            );

            const speed = Number($("speed").value);

            playbackPosition +=
                delta * frequency * speed;

            if (playbackPosition >= frames.length) {

                playbackPosition %= frames.length;
            }

            const index = Math.floor(playbackPosition);

            if (index !== currentFrame) {

                showFrame(index);
            }
        }

        lastTime = time;
    }

    controls.update();

    renderer.render(scene, camera);
}

requestAnimationFrame(animate);
