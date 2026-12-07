import * as THREE from "three";
const plugInGait = {

    name: "Plug-in Gait + Cluster",

    segments: {

        head: [
            "LFHD", "RFHD", "LBHD", "RBHD"
        ],

        trunk: [
            "C7", "T10", "CLAV", "STRN", "RBAK"
        ],

        pelvis: [
            "LASI", "RASI", "LPSI", "RPSI",
            "LILC", "RILC"
        ],

        arms: [
            "LSHO", "LUPA", "LELB", "LFRM",
            "LWRA", "LWRB",
            "RSHO", "RUPA", "RELB", "RFRM",
            "RWRA", "RWRB"
        ],

        legs: [
            "LTH1", "LTH2", "LTH3", "LTH4",
            "LKNL",
            "LTI1", "LTI2", "LTI3", "LTI4",
            "LANK", "LHEE", "LMT1", "LMT5",
            "RTH1", "RTH2", "RTH3", "RTH4",
            "RKNL",
            "RTI1", "RTI2", "RTI3", "RTI4",
            "RANK", "RHEE", "RMT1", "RMT5"
        ]
    },

    connections: [

        // Kopf
        ["LFHD", "RFHD"],
        ["RFHD", "RBHD"],
        ["RBHD", "LBHD"],
        ["LBHD", "LFHD"],
        ["LBHD", "C7"],
        ["RBHD", "C7"],

        // Rumpf
        ["C7", "T10"],
        ["C7", "CLAV"],
        ["CLAV", "STRN"],
        ["RBAK", "C7"],
        ["RBAK", "T10"],

        // Schultern
        ["LSHO", "CLAV"],
        ["RSHO", "CLAV"],

        // Linker Arm
        ["LSHO", "LELB"],
        ["LSHO", "LUPA"],
        ["LUPA", "LELB"],
        ["LELB", "LFRM"],
        ["LELB", "LWRA"],
        ["LELB", "LWRB"],
        ["LFRM", "LWRA"],
        ["LFRM", "LWRB"],
        ["LWRA", "LWRB"],

        // Rechter Arm
        ["RSHO", "RELB"],
        ["RSHO", "RUPA"],
        ["RUPA", "RELB"],
        ["RELB", "RFRM"],
        ["RELB", "RWRA"],
        ["RELB", "RWRB"],
        ["RFRM", "RWRA"],
        ["RFRM", "RWRB"],
        ["RWRA", "RWRB"],

        // Rumpf und Becken
        ["T10", "LPSI"],
        ["T10", "RPSI"],
        ["STRN", "LASI"],
        ["STRN", "RASI"],

        // Becken
        ["LASI", "RASI"],
        ["RASI", "RPSI"],
        ["RPSI", "LPSI"],
        ["LPSI", "LASI"],
        ["LILC", "LASI"],
        ["LILC", "LPSI"],
        ["RILC", "RASI"],
        ["RILC", "RPSI"],

        // Beine
        ["LASI", "LKNL"],
        ["LKNL", "LANK"],
        ["RASI", "RKNL"],
        ["RKNL", "RANK"],

        // Füsse
        ["LANK", "LHEE"],
        ["LHEE", "LMT1"],
        ["LHEE", "LMT5"],
        ["LMT1", "LMT5"],

        ["RANK", "RHEE"],
        ["RHEE", "RMT1"],
        ["RHEE", "RMT5"],
        ["RMT1", "RMT5"]
    ]
};


// Markercluster ergänzen

for (const prefix of ["LTH", "RTH", "LTI", "RTI"]) {

    for (let i = 1; i <= 4; i++) {

        for (let j = i + 1; j <= 4; j++) {

            plugInGait.connections.push([
                prefix + i,
                prefix + j
            ]);
        }
    }
}

function parseCSVLine(line, delimiter = ",") {

    const cells = [];
    let cell = "";
    let quoted = false;

    for (let i = 0; i < line.length; i++) {

        const c = line[i];

        if (c === '"') {

            if (quoted && line[i + 1] === '"') {
                cell += '"';
                i++;
            } else {
                quoted = !quoted;
            }

        } else if (c === delimiter && !quoted) {

            cells.push(cell.trim());
            cell = "";

        } else {

            cell += c;
        }
    }

    cells.push(cell.trim());

    return cells;
}

function readViconCSV(text) {

    const rows = text
        .replace(/^\uFEFF/, "")
        .split(/\r?\n/);

   // Trennzeichen automatisch erkennen
const delimiters = [",", ";", "\t"];

let delimiter = ",";
let start = -1;

for (const candidate of delimiters) {

    const index = rows.findIndex(row => {

        const cells = parseCSVLine(row, candidate);

        return cells[0].toLowerCase() === "trajectories";
    });

    if (index < 0) continue;

    const header = parseCSVLine(
        rows[index + 3] || "",
        candidate
    );

    if (
        header[0].toLowerCase() === "frame" &&
        header[2]?.toUpperCase() === "X"
    ) {
        delimiter = candidate;
        start = index;
        break;
    }
}

if (start < 0) {
    throw new Error(
        "Kein Vicon-Trajectories-Abschnitt gefunden."
    );
}

console.log(
    "Erkanntes Trennzeichen:", delimiter
);

// Aufnahmefrequenz auslesen
const rate = Number(
    parseCSVLine(rows[start + 1], delimiter)[0]
);

if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error(
        "Ungültige Aufnahmefrequenz."
    );
}

    const header = parseCSVLine(rows[start + 2], delimiter);
    const units = parseCSVLine(rows[start + 4], delimiter);
    const columns = [];

    for (let i = 2; i < header.length; i += 3) {

        if (!header[i]) continue;

        if (
            units[i] !== "mm" ||
            units[i + 1] !== "mm" ||
            units[i + 2] !== "mm"
        ) continue;

        columns.push({

            name: header[i].split(":").pop(),

            index: i
        });
    }

    const names = columns.map(c => c.name);

    if (new Set(names).size !== names.length) {
        throw new Error(
            "Mehrere Personen oder doppelte Markernamen."
        );
    }

    const required = [
        "LFHD", "RFHD", "C7",
        "LASI", "RASI", "LANK", "RANK"
    ];

    if (!required.every(name => names.includes(name))) {
        throw new Error(
            "Markersystem noch nicht unterstützt."
        );
    }

    const result = [];

    for (let i = start + 5; i < rows.length; i++) {

        if (!rows[i].trim()) break;

        const cells = parseCSVLine(rows[i], delimiter);

        if (
            !cells[0] ||
            !Number.isFinite(Number(cells[0]))
        ) break;

        const positions = {};

        for (const column of columns) {

            const j = column.index;

            const values = cells.slice(j, j + 3);

            if (
                values.length !== 3 ||
                values.some(v => v === "")
            ) continue;

            const xyz = values.map(Number);

            if (!xyz.every(Number.isFinite)) continue;

            positions[column.name] =
                new THREE.Vector3(...xyz);
        }

        result.push({

            number: Number(cells[0]),

            positions: positions
        });
    }

    if (!result.length) {
        throw new Error("Keine Frames gefunden.");
    }

    return {
        frequency: rate,
        markerNames: names,
        frames: result
    };
}
// ==========================================
// 5B. THEIA-DATEN EINLESEN
// ==========================================

function readTheiaCSV(text) {

    const rows = text
        .replace(/^\uFEFF/, "")
        .split(/\r?\n/);

    let start = -1;
    let delimiter = ",";

    for (const candidate of [",", ";", "\t"]) {

        const index = rows.findIndex(row =>
            parseCSVLine(row, candidate)[0]
                .toLowerCase() === "model outputs"
        );

        if (index < 0) continue;

        const axes = parseCSVLine(
            rows[index + 3] || "",
            candidate
        );

        if (axes.includes("TX") &&
            axes.includes("TY") &&
            axes.includes("TZ")) {

            start = index;
            delimiter = candidate;
            break;
        }
    }

    if (start < 0) {
        throw new Error(
            "Keine Theia-Model-Outputs gefunden."
        );
    }

    const rate = Number(
        parseCSVLine(rows[start + 1], delimiter)[0]
    );

    if (!Number.isFinite(rate) || rate <= 0) {
        throw new Error(
            "Ungültige Aufnahmefrequenz."
        );
    }

    const names = parseCSVLine(
        rows[start + 2], delimiter
    );

    const axes = parseCSVLine(
        rows[start + 3], delimiter
    );

    const units = parseCSVLine(
        rows[start + 4], delimiter
    );

    const columns = [];

    let currentName = "";

    // Nur TX, TY und TZ in mm auswählen

    for (let i = 2; i < axes.length; i++) {

        if (names[i]) {
            currentName = names[i];
        }

        if (
            currentName &&
            axes[i] === "TX" &&
            axes[i + 1] === "TY" &&
            axes[i + 2] === "TZ" &&
            units[i] === "mm" &&
            units[i + 1] === "mm" &&
            units[i + 2] === "mm"
        ) {

            columns.push({
                name: currentName.split(":").pop(),
                index: i
            });
        }
    }

    if (!columns.length) {
        throw new Error(
            "Keine Theia-Positionskanäle gefunden."
        );
    }

    // Nur ein einheitliches Körpermodell; keine Weltkoordinaten-Referenz.
    const allowed = new Set(Object.values(createTheiaProfile([]).segments).flat());
    for (let i = columns.length - 1; i >= 0; i--) {
        const canonical = [...allowed].find(n => n.toLowerCase() === columns[i].name.toLowerCase());
        if (!canonical) columns.splice(i, 1);
        else columns[i].name = canonical;
    }
    if (!columns.length) throw new Error("Keine unterstützten Theia-4X4-Segmente gefunden.");
    const markerNames = columns.map(c => c.name);

    if (new Set(markerNames).size !== markerNames.length) {
        throw new Error(
            "Doppelte Segmentnamen oder mehrere Personen."
        );
    }

    const frames = [];
    let rejected = 0;
    let validCount = 0;

    for (let i = start + 5; i < rows.length; i++) {

        if (!rows[i].trim()) break;

        const cells = parseCSVLine(
            rows[i], delimiter
        );

        if (
            !cells[0] ||
            !Number.isFinite(Number(cells[0]))
        ) break;

        const positions = {};

        for (const column of columns) {

            const values = cells.slice(
                column.index,
                column.index + 3
            );

            if (
                values.length !== 3 ||
                values.some(v => v === "")
            ) {
                rejected++;
                continue;
            }

            const xyz = values.map(Number);

            // Unplausible Werte ausschliessen

            if (
                !xyz.every(Number.isFinite) ||
                xyz.some(v => Math.abs(v) > 100000) ||
                xyz.every(v => v === 0)
            ) {
                rejected++;
                continue;
            }

            positions[column.name] =
                new THREE.Vector3(...xyz);

            validCount++;
        }

        frames.push({
            number: Number(cells[0]),
            positions
        });
    }

    if (!frames.length || !validCount) {
        throw new Error(
            "Keine plausiblen Theia-Positionen gefunden."
        );
    }

    console.log("Theia-Segmente:", markerNames);

    console.log(
        "Ausgeschlossene Positionstripel:", rejected
    );

    return {
        frequency: rate,
        markerNames,
        frames,
        rejected
    };
}
// ==========================================
// 5C. THEIA-SEGMENTPROFIL
// ==========================================

function createTheiaProfile(names) {
    const segments = {
        head: ["head_4X4"],
        trunk: ["torso_4X4", "l_clavicle_4X4", "r_clavicle_4X4"],
        pelvis: ["pelvis_4X4"],
        arms: ["l_uarm_4X4", "l_larm_4X4", "l_hand_4X4",
               "r_uarm_4X4", "r_larm_4X4", "r_hand_4X4"],
        legs: ["l_thigh_4X4", "l_shank_4X4", "l_foot_4X4", "l_toes_4X4",
               "r_thigh_4X4", "r_shank_4X4", "r_foot_4X4", "r_toes_4X4"]
    };
    const connections = [["head_4X4", "torso_4X4"], ["torso_4X4", "pelvis_4X4"]];
    for (const side of ["l", "r"]) {
        for (const chain of [
            ["torso_4X4", ...["clavicle", "uarm", "larm", "hand"].map(n => side + "_" + n + "_4X4")],
            ["pelvis_4X4", ...["thigh", "shank", "foot", "toes"].map(n => side + "_" + n + "_4X4")]
        ]) {
            for (let i = 1; i < chain.length; i++) connections.push([chain[i-1], chain[i]]);
        }
    }
    return { name: "Theia – Segmentursprünge (experimentell)", segments,
        connections: connections.filter(([a,b]) => names.includes(a) && names.includes(b)) };
}


export {plugInGait, readViconCSV, readTheiaCSV, createTheiaProfile};
