const express = require("express");
const http = require("http");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const multer = require("multer");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    },
    maxHttpBufferSize: 50 * 1024 * 1024,
    pingInterval: 25000,
    pingTimeout: 20000
});

const PORT = process.env.PORT || 3000;
const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const SONG_DIR = process.env.SONGS_DIR || path.join(ROOT_DIR, "uploads", "christmas-songs");
const SONG_DB = path.join(SONG_DIR, "playlist.json");
const MUSIC_DIR = process.env.MUSIC_DIR || path.join(ROOT_DIR, "uploads", "music-library");
const MUSIC_DB = path.join(MUSIC_DIR, "library.json");
const MUSIC_CATALOG_FILE = path.join(PUBLIC_DIR, "santa-tracker-library.json");
fs.mkdirSync(SONG_DIR, { recursive: true });
fs.mkdirSync(MUSIC_DIR, { recursive: true });
let christmasSongs = [];
try { christmasSongs = JSON.parse(fs.readFileSync(SONG_DB, "utf8")); if (!Array.isArray(christmasSongs)) christmasSongs = []; } catch { christmasSongs = []; }
function saveChristmasSongs(){ fs.writeFileSync(SONG_DB, JSON.stringify(christmasSongs, null, 2)); }
const songStorage = multer.diskStorage({ destination: (_req,_file,cb)=>cb(null,SONG_DIR), filename: (_req,file,cb)=>{const ext=(path.extname(file.originalname||"").toLowerCase().replace(/[^.a-z0-9]/g,"")||".mp3").slice(0,8);cb(null,crypto.randomUUID()+ext)} });
const songUpload = multer({storage:songStorage,limits:{fileSize:100*1024*1024},fileFilter:(_req,file,cb)=>{const ok=/^audio\//i.test(file.mimetype)||/\.(mp3|m4a|wav|ogg|aac|flac|opus)$/i.test(file.originalname||"");cb(ok?null:new Error("Please upload an audio file."),ok)}});
let uploadedMusic=[];try{uploadedMusic=JSON.parse(fs.readFileSync(MUSIC_DB,"utf8"));if(!Array.isArray(uploadedMusic))uploadedMusic=[]}catch{uploadedMusic=[]}
function saveUploadedMusic(){fs.writeFileSync(MUSIC_DB,JSON.stringify(uploadedMusic,null,2))}
const musicStorage=multer.diskStorage({destination:(_req,_file,cb)=>cb(null,MUSIC_DIR),filename:(_req,file,cb)=>{const ext=(path.extname(file.originalname||"").toLowerCase().replace(/[^.a-z0-9]/g,"")||".mp3").slice(0,8);cb(null,crypto.randomUUID()+ext)}});
const musicUpload=multer({storage:musicStorage,limits:{fileSize:100*1024*1024,files:1000},fileFilter:(_req,file,cb)=>{const ok=/^audio\//i.test(file.mimetype)||/\.(mp3|m4a|wav|ogg|aac|flac|opus)$/i.test(file.originalname||"");cb(ok?null:new Error("Please upload audio files only."),ok)}});
function getMusicLibrary(){let santa=[];try{santa=JSON.parse(fs.readFileSync(MUSIC_CATALOG_FILE,"utf8")).tracks||[]}catch{}return [...santa,...uploadedMusic.map(x=>({...x,source:"Uploaded"}))]}
function findMusicTrack(id){return getMusicLibrary().find(x=>x.id===String(id||""))||null}

if (!fs.existsSync(PUBLIC_DIR)) {
    fs.mkdirSync(PUBLIC_DIR, { recursive: true });
}

console.log("Cast root:", ROOT_DIR);
console.log("Public folder:", PUBLIC_DIR);
console.log("Public exists:", fs.existsSync(PUBLIC_DIR));
console.log("Files:", fs.existsSync(PUBLIC_DIR) ? fs.readdirSync(PUBLIC_DIR) : []);

app.use(express.json({ limit: "100mb" }));
app.use(express.urlencoded({ extended: true, limit: "100mb" }));

// Set SONGS_DIR to a mounted Render disk path (for example /var/data/christmas-songs) for durable song storage.
app.get("/api/christmas-songs",(_req,res)=>res.json(christmasSongs.map(({id,title,options,url,filename})=>({id,title,options,url,filename}))));
app.post("/api/christmas-songs",songUpload.single("audio"),(req,res)=>{
 if(!req.file)return res.status(400).json({error:"Choose an audio file first."});
 const title=String(req.body.title||req.file.originalname||"Christmas song").trim().slice(0,100);
 let options=[];try{options=JSON.parse(req.body.options||"[]")}catch{}
 options=Array.isArray(options)?options.slice(0,4).map(x=>String(x||"").trim().slice(0,80)):[];
 const correctIndex=Math.max(0,Math.min(3,Number(req.body.correctIndex)||0));
 if(options.length!==4||options.some(x=>!x)){fs.unlinkSync(req.file.path);return res.status(400).json({error:"Add four answer choices before uploading this song."})}
 const song={id:crypto.randomUUID(),title,options,correctIndex,filename:req.file.filename,url:"/songs/"+encodeURIComponent(req.file.filename),uploadedAt:new Date().toISOString()};
 christmasSongs.push(song);saveChristmasSongs();res.json({song:{id:song.id,title:song.title,options:song.options,url:song.url,filename:song.filename}});
});
app.use("/songs",express.static(SONG_DIR,{fallthrough:false,maxAge:"1h"}));
app.use("/music-files",express.static(MUSIC_DIR,{fallthrough:false,maxAge:"1h"}));
app.get("/api/music-library",(_req,res)=>{const tracks=getMusicLibrary();res.json({tracks,total:tracks.length,uploaded:uploadedMusic.length})});
app.post("/api/music-library",musicUpload.array("audio",1000),(req,res)=>{const files=req.files||[];if(!files.length)return res.status(400).json({error:"Choose one or more audio files first."});let titles=[];try{titles=JSON.parse(req.body.titles||"[]")}catch{}const added=files.map((file,n)=>{const title=String(titles[n]||file.originalname||"Uploaded track").replace(/\.[^.]+$/,"").trim().slice(0,120)||"Uploaded track";let categories=[];try{categories=JSON.parse(req.body.categories||"[]")}catch{}const requestedCategory=String(categories[n]||"");const category=["songs","loops","fx","soundtracks","other"].includes(requestedCategory)||/^custom-[a-z0-9-]{1,24}$/.test(requestedCategory)?requestedCategory:"other";const song={id:crypto.randomUUID(),title,filename:file.filename,url:"/music-files/"+encodeURIComponent(file.filename),uploadedAt:new Date().toISOString(),source:"Uploaded",category};uploadedMusic.push(song);return song});saveUploadedMusic();res.json({added,total:getMusicLibrary().length,uploaded:uploadedMusic.length})});
app.get("/guess-song-background.png",(_req,res)=>res.sendFile(path.join(ROOT_DIR,"Canva - download (1).png")));

// Serve every file inside Cast/public
app.use(express.static(PUBLIC_DIR, {
    extensions: ["html"],
    index: "index.html"
}));

// Explicit pages
app.get("/", (req, res) => {
    const file = path.join(PUBLIC_DIR, "index.html");

    if (!fs.existsSync(file)) {
        return res.status(404).send(
            "<h1>Rohans Web TV Display</h1><p>index.html was not found in Cast/public.</p>"
        );
    }

    res.sendFile(file);
});

app.get("/index.html", (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

app.get("/bingo-win.mp3", (req, res) => res.sendFile(path.join(ROOT_DIR, "screenrecorder-20260511-16102_Tech_House_RMX_02.mp3")));

app.get("/viewer", (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, "viewer.html"));
});

app.get("/viewer.html", (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, "viewer.html"));
});

// Editor route: supports editor.html if present
app.get("/editor", (req, res) => {
    const file = path.join(PUBLIC_DIR, "editor.html");

    if (!fs.existsSync(file)) {
        return res.status(404).send(
            "<h1>Editor not found</h1><p>Create Cast/public/editor.html to use the editor.</p>"
        );
    }

    res.sendFile(file);
});

app.get("/editor.html", (req, res) => {
    const file = path.join(PUBLIC_DIR, "editor.html");

    if (!fs.existsSync(file)) {
        return res.status(404).send(
            "<h1>Editor not found</h1><p>Create Cast/public/editor.html to use the editor.</p>"
        );
    }

    res.sendFile(file);
});

app.get("/health", (req, res) => {
    res.json({
        ok: true,
        service: "Rohans Web TV Display",
        time: new Date().toISOString(),
        files: {
            index: fs.existsSync(path.join(PUBLIC_DIR, "index.html")),
            viewer: fs.existsSync(path.join(PUBLIC_DIR, "viewer.html")),
            editor: fs.existsSync(path.join(PUBLIC_DIR, "editor.html"))
        }
    });
});

let currentState = {
    codeBoogieProgram: [],
    image: null,
    mediaQueue: [], mediaIndex: 0, mediaRepeat: true, imageDuration: 10, mediaPlaying: false, christmasCountdown: false, christmasDisplay: "countdown", elfBandInstruments: ["bass","drums","bell","guitar","synth","vox"], djSession: {active:false,playing:false,track:"mix87"}, christmasLights: true, christmasSnow: true, christmasTheme: "classic", christmasFormat: "all", christmasTarget: "2026-12-25", christmasTitle: "CHRISTMAS IS COMING", christmasGreeting: "", christmasGreetingVisible: false,
    audioLevel: 0,
    scale: 1,
    rotation: 0,
    mode: 0,
    auto: true,
    speed: 1,
    intensity: 1,
    brightness: 1,
    color: "#ff9800",
    effect: "none",
    audioReactive: true,
    lights: true,
    beamEnabled: true, beamColor: "#ff3d81", beamBrightness: .75, beamSpeed: .6, beamCount: 6, beamWidth: .14, beamMotion: "sweep", strobeEnabled: false,
    message: "",
    messageVisible: false,
    announcement: "",
    announcementVisible: false,
    screensaver: false,
    screensaverEnabled: true,
    screensaverDelay: 60,
    screensaverWallpaper: "aurora",
    screensaverSound: false,
    timerMode: "none",
    timerRunning: false,
    timerDuration: 0,
    timerStartedAt: 0,
    timerElapsed: 0,
    halloweenActive: false,
    halloweenScores: [0,0,0],
    halloweenSides: 2,
    halloweenNames: ["Side 1","Side 2","Side 3"],
    bingoActive: false, bingoNumber: 0, bingoCalled: [], bingoWinner: "", bingoWinnerType: "", bingoRound: 1, bingoLastCall: 0
};

let controllers = 0;
let viewers = 0;
let tvLocked = true;

// Christmas Song Quiz session state. Keep this in memory while the Cast server is running.
let musicSession = null;
let musicQuestion = null;
let musicQuestionTimer = null;

function musicPublicState() {
    const players = musicSession ? Array.from(musicSession.players.values())
        .map(({id, name, score, answered}) => ({id, name, score, answered}))
        .sort((a, b) => b.score - a.score) : [];
    return { active: !!musicSession, code: musicSession ? musicSession.code : "", players };
}

function emitMusicState() {
    io.emit("music-game-state", musicPublicState());
}

function finishMusicQuestion() {
    if (!musicQuestion) return;
    if (musicQuestionTimer) clearTimeout(musicQuestionTimer);
    musicQuestionTimer = null;
    const correctAnswer = musicQuestion.options[musicQuestion.correctIndex] || musicQuestion.title;
    io.emit("music-game-reveal", { correctAnswer, title: musicQuestion.title });
    musicQuestion = null;
    emitMusicState();
}

io.on("connection", (socket) => {
    console.log("Socket connected:", socket.id);

    socket.on("identify", (role) => {
        if (socket.role) return;

        if (role === "player") { socket.role = "player"; socket.emit("bingo-state", currentState); }
        else if (role === "controller") {
            socket.role = "controller";
            controllers++;
            console.log("Controller connected:", socket.id);
            socket.emit("bingo-state", currentState);
            socket.emit("controller-initial-state", currentState);
        } else if(role==="music-controller"){socket.role="music-controller";socket.emit("music-game-state",musicPublicState());socket.emit("music-library",christmasSongs.map(({id,title,options,correctIndex,url,filename})=>({id,title,options,correctIndex,url,filename})))}
        else if(role==="music-player"){socket.role="music-player"}
        else if(role==="codeboogie-kiosk"){socket.role="codeboogie-kiosk"}
        else if(role==="band-kiosk"){socket.role="band-kiosk";socket.emit("controller-initial-state",currentState)}
        else if (role === "preview") {
            socket.role = "preview";
            socket.emit("initial-state", currentState);
            socket.emit("music-game-state", musicPublicState());
            if(musicSession) socket.emit("music-game-session", {active:true,code:musicSession.code});
            socket.emit("tv-lock-state", {locked:tvLocked});
        } else if (role === "viewer") {
            socket.role = "viewer";
            viewers++;
            console.log("TV viewer connected:", socket.id);
            socket.emit("initial-state", currentState);
            socket.emit("music-game-state", musicPublicState());
            if(musicSession) socket.emit("music-game-session", {active:true,code:musicSession.code});
            socket.emit("tv-lock-state", {locked:tvLocked});
        } else {
            return;
        }

        sendConnectionStatus();
    });

    socket.on("controller-image", (data) => {
        if (socket.role !== "controller") return;
        if (!data || typeof data.image !== "string") return;

        currentState.image = data.image;

        io.emit("controller-image", {
            image: data.image
        });
    });

    socket.on("audio-level", (data) => {
        if (socket.role !== "controller") return;

        let level = Number(data && data.level);
        if (!Number.isFinite(level)) level = 0;

        level = Math.max(0, Math.min(255, level));
        currentState.audioLevel = level;

        socket.broadcast.emit("audio-level", { level });
    });

    socket.on("image-scale", (data) => {
        if (socket.role !== "controller") return;

        let scale = Number(data && data.scale);
        if (!Number.isFinite(scale)) return;

        scale = Math.max(0.2, Math.min(3, scale));
        currentState.scale = scale;

        socket.broadcast.emit("image-scale", { scale });
    });

    socket.on("image-rotation", (data) => {
        if (socket.role !== "controller") return;

        let rotation = Number(data && data.rotation);
        if (!Number.isFinite(rotation)) return;

        currentState.rotation = rotation;

        socket.broadcast.emit("image-rotation", { rotation });
    });

    socket.on("elf-band-control", (data) => {
        if (!["controller","band-kiosk"].includes(socket.role) || !data || typeof data !== "object") return;
        const allowed = ["bass","drums","bell","guitar","synth","sax","boombox","rap","tamb","vox","xylo"];
        const allowedActions = ["show","set-band","start","stop","hide","clear","trumpet","toggle-instrument"];
        const action = String(data.action || "");
        if (socket.role === "band-kiosk" && action !== "toggle-instrument") return;
        if (!allowedActions.includes(action)) return;
        let instruments = Array.isArray(currentState.elfBandInstruments)
            ? currentState.elfBandInstruments.filter(id => allowed.includes(id)).slice(0,6)
            : [];
        if (action === "toggle-instrument" && allowed.includes(data.instrument)) {
            if (instruments.includes(data.instrument)) {
                instruments = instruments.filter(id => id !== data.instrument);
            } else if (instruments.length < 6) {
                instruments.push(data.instrument);
            } else {
                return;
            }
        } else if (Array.isArray(data.instruments) && ["show","set-band","start","clear"].includes(action)) {
            instruments = data.instruments.filter(id => allowed.includes(id)).slice(0,6);
        }
        currentState.elfBandInstruments = instruments;
        io.emit("elf-band-control", { action, instrument: allowed.includes(data.instrument) ? data.instrument : null, instruments });
    });
    
    socket.on("codeboogie-control", (data) => {
        if (socket.role !== "controller" || !data || typeof data !== "object") return;
        const allowed = ["left-arm","right-arm","left-foot","right-foot","jump","split","shake","clap","floss","pony"];
        const clean = (items, depth=0) => {
            if (!Array.isArray(items) || depth>2) return [];
            return items.slice(0,24).map(item => {
                if (typeof item === "string" && allowed.includes(item)) return item;
                if (item && typeof item === "object" && Number.isInteger(Number(item.repeat)) && Number(item.repeat)>=2 && Number(item.repeat)<=5) return {repeat:Number(item.repeat),steps:clean(item.steps,depth+1)};
                return null;
            }).filter(Boolean);
        };
        const action=String(data.action||"");
        if(action==="stop"||action==="idle"){io.emit("codeboogie-control",{action:"idle"});return;}
        if(action!=="run")return;
        const steps=clean(data.steps);
        if(!steps.length)return;
        currentState.codeBoogieProgram=steps;
        const style=["classic","footwork","party","arms"].includes(String(data.style||""))?String(data.style):"classic";
        io.emit("codeboogie-control",{action:"run",steps,random:!!data.random,style});
    });
    socket.on("codeboogie-kiosk-program", (data) => {
        if(socket.role!=="codeboogie-kiosk"||!data||!Array.isArray(data.steps))return;
        const allowed=["left-arm","right-arm","left-foot","right-foot","jump","split","shake","clap","floss","pony"];
        const clean=(items,depth=0)=>!Array.isArray(items)||depth>2?[]:items.slice(0,24).map(item=>{
            if(typeof item==="string"&&allowed.includes(item))return item;
            if(item&&typeof item==="object"&&Number.isInteger(Number(item.repeat))&&Number(item.repeat)>=2&&Number(item.repeat)<=5)return{repeat:Number(item.repeat),steps:clean(item.steps,depth+1)};
            return null;
        }).filter(Boolean);
        const steps=clean(data.steps);
        if(!steps.length){socket.emit("codeboogie-kiosk-status",{message:"Add some valid dance blocks first."});return;}
        currentState.codeBoogieProgram=steps;
        const defaultSong="8041_00fe4789aac3d36aa7e916be8c265c7c_Codeboogie_140bpm_withRAP_2";
        const requestedSong=String(data.songId||defaultSong);
        const allowedSongs=["8036_128804488e163a6aa6282a36f724b584_Codeboogie_120bpm","8039_5fb6d2a5738d04a3657c780dbf15c2ed_Codeboogie_130bpm",defaultSong];
        const song=findMusicTrack(allowedSongs.includes(requestedSong)?requestedSong:defaultSong);
        const style=["classic","footwork","party","arms"].includes(String(data.style||""))?String(data.style):"classic";
        if(song){const session={...currentState.djSession,active:true,playing:true,stopped:false,track:song.id,songId:song.id,trackUrl:song.url,trackTitle:song.title};currentState.djSession=session;io.emit("dj-session-control",{action:"play",track:song.id,trackUrl:song.url,trackTitle:song.title,session});}
        io.emit("codeboogie-control",{action:"run",steps,random:false,style});
        socket.emit("codeboogie-kiosk-status",{message:"Your coded dance is on the big screen!"});
    });
    socket.on("codeboogie-kiosk-request", () => {
        if(socket.role!=="codeboogie-kiosk")return;
        if(Array.isArray(currentState.codeBoogieProgram)&&currentState.codeBoogieProgram.length){
            io.emit("codeboogie-control",{action:"run",steps:currentState.codeBoogieProgram,random:false});
        }else{
            socket.emit("codeboogie-kiosk-status",{message:"The host has not sent a dance routine yet."});
        }
    });

    socket.on("dj-session-control", (data) => {
        if (socket.role !== "controller" || !data || typeof data !== "object") return;
        const allowedActions = ["show","play","play-audio","pause","stop","hide","select"];
        const action = String(data.action || "");
        if (!allowedActions.includes(action)) return;
        const legacy = {mix87:"10433_83bd43b698e1b4a0e305af1f4fb7340a_wrapbattle_87_2_loop",mix80:"10438_f5d20dd491e804a3d6285f85ee587d25_wrapbattle_80_loop",mix110:"10439_074aeed2b4feb9b73bafdf705ffb2156_wrapbattle_110_loop"};
        const requested = String(data.songId || data.track || currentState.djSession?.track || "mix87");
        const song = findMusicTrack(legacy[requested] || requested);
        if (!song) return;
        const session = {...(currentState.djSession || {active:false,playing:false,track:"mix87"}),track:song.id,songId:song.id,trackUrl:song.url,trackTitle:song.title,stopped:false};
        if (action === "show") { session.active = true; session.playing = false; }
        if (action === "play") { session.active = true; session.playing = true; }
        if (action === "play-audio") { session.active = false; session.playing = true; }
        if (action === "pause") session.playing = false;
        if (action === "stop") { session.playing = false; session.stopped = true; }
        if (action === "hide") { session.active = false; session.playing = false; session.stopped = true; }
        currentState.djSession = session;
        io.emit("dj-session-control", {action,track:song.id,trackUrl:song.url,trackTitle:song.title,session});
    });

    socket.on("challenge-show", (data) => {
        if (socket.role !== "controller" || !data || typeof data !== "object") return;
        const text = String(data.text || "").trim().slice(0, 180);
        const category = String(data.category || "Random challenge").trim().slice(0, 40);
        if (!text) return;
        io.emit("challenge-show", { text, category });
    });
    socket.on("challenge-hide", () => {
        if (socket.role !== "controller") return;
        io.emit("challenge-hide");
    });

    socket.on("tv-lock", (data) => {
        if (!["controller","viewer"].includes(socket.role)) return;
        tvLocked = !!(data && data.locked);
        io.emit("tv-lock-state", {locked:tvLocked});
    });
    socket.on("screensaver-wake", () => { if (socket.role !== "viewer") return; if (currentState.screensaver) { currentState.screensaver = false; io.emit("display-settings", currentState); } });
    socket.on("tv-screensaver-settings", (data) => {
        if (socket.role !== "viewer" || !data || typeof data !== "object") return;
        if (typeof data.screensaverEnabled === "boolean") currentState.screensaverEnabled = data.screensaverEnabled;
        if (Number.isFinite(Number(data.screensaverDelay))) currentState.screensaverDelay = Math.max(15, Math.min(600, Number(data.screensaverDelay)));
        if (["aurora","midnight","sunset","orange"].includes(data.screensaverWallpaper)) currentState.screensaverWallpaper = data.screensaverWallpaper;
        if (typeof data.screensaverSound === "boolean") currentState.screensaverSound = data.screensaverSound;
        io.emit("display-settings", currentState);
    });
    socket.on("tv-remote", (data) => {
        if (socket.role !== "controller" || !data) return;
        const key = String(data.key || "");
        if (!["up","down","left","right","ok","back","home","volume-up","volume-down","mute","play-pause"].includes(key)) return;
        io.emit("tv-remote", {key});
    });
    socket.on("display-settings", (data) => {
        if (socket.role !== "controller" || !data || typeof data !== "object") return;
        const allowed = ["mediaQueue","mediaIndex","mediaRepeat","imageDuration","imageMode","mediaPlaying","christmasCountdown","christmasDisplay","elfBandInstruments","djSession","christmasLights","christmasSnow","christmasTheme","christmasFormat","christmasTarget","christmasTitle","christmasGreeting","christmasGreetingVisible","mode","auto","speed","intensity","brightness","color","effect","audioReactive","lights","beamEnabled","beamColor","beamBrightness","beamSpeed","beamCount","beamWidth","beamMotion","strobeEnabled","message","messageVisible","announcement","announcementVisible","screensaver","screensaverEnabled","screensaverDelay","screensaverWallpaper","screensaverSound","timerMode","timerRunning","timerDuration","timerStartedAt","timerElapsed","halloweenActive","halloweenScores","halloweenSides","halloweenNames","bingoActive","bingoNumber","bingoCalled","bingoWinner","bingoWinnerType","bingoRound","bingoLastCall"];
        for (const key of allowed) {
            if (Object.prototype.hasOwnProperty.call(data,key)) currentState[key]=data[key];
        }
        currentState.screensaverEnabled = currentState.screensaverEnabled !== false;
        currentState.screensaverDelay = Math.max(15, Math.min(600, Number(currentState.screensaverDelay) || 60));
        if (!["aurora","midnight","sunset","orange"].includes(currentState.screensaverWallpaper)) currentState.screensaverWallpaper = "aurora";
        currentState.screensaverSound = !!currentState.screensaverSound;
        io.emit("display-settings", currentState);
    });

    socket.on("music-game-start",()=>{if(socket.role!=="music-controller")return;if(musicQuestionTimer)clearTimeout(musicQuestionTimer);musicQuestionTimer=null;musicQuestion=null;const code=String(Math.floor(100000+Math.random()*900000));musicSession={code,players:new Map()};io.emit("music-game-session",{active:true,code});emitMusicState()});
socket.on("music-game-end",()=>{if(socket.role!=="music-controller")return;if(musicQuestionTimer)clearTimeout(musicQuestionTimer);musicQuestionTimer=null;musicQuestion=null;musicSession=null;io.emit("music-game-ended");emitMusicState()});
socket.on("music-game-join",data=>{if(socket.role!=="music-player"||!musicSession||String(data?.code||"")!==musicSession.code){socket.emit("music-game-join-error",{message:"That game code is not active. Scan the TV QR code again."});return}const name=String(data?.name||"Player").trim().slice(0,22)||"Player";musicSession.players.set(socket.id,{id:socket.id,name,score:0,answered:false});socket.emit("music-game-joined",{name,code:musicSession.code});io.emit("music-game-player-joined",{name});emitMusicState();if(musicQuestion)socket.emit("music-game-question",{title:musicQuestion.title,url:musicQuestion.url,options:musicQuestion.options,duration:musicQuestion.duration,startedAt:musicQuestion.startedAt})});
socket.on("music-game-question",data=>{if(socket.role!=="music-controller"||!musicSession)return;const song=christmasSongs.find(x=>x.id===String(data?.songId||""));if(!song)return;if(musicQuestionTimer)clearTimeout(musicQuestionTimer);const duration=Math.max(5,Math.min(90,Number(data?.duration)||15));musicQuestion={title:song.title,url:song.url,options:song.options,correctIndex:song.correctIndex,duration,startedAt:Date.now()};musicSession.players.forEach(p=>p.answered=false);io.emit("music-game-question",{title:song.title,url:song.url,options:song.options,duration,startedAt:musicQuestion.startedAt});musicQuestionTimer=setTimeout(finishMusicQuestion,duration*1000);emitMusicState()});
socket.on("music-game-answer",data=>{if(socket.role!=="music-player"||!musicSession||!musicQuestion)return;const player=musicSession.players.get(socket.id);if(!player||player.answered)return;const answer=Number(data?.answerIndex);if(!Number.isInteger(answer)||answer<0||answer>3)return;player.answered=true;const elapsed=Math.max(0,Date.now()-musicQuestion.startedAt),correct=answer===musicQuestion.correctIndex,points=correct?Math.max(100,Math.round(1000*(1-elapsed/(musicQuestion.duration*1000)))):0;player.score+=points;socket.emit("music-game-answer-received",{correct,points});io.emit("music-game-score-update",musicPublicState().players);emitMusicState()});
socket.on("music-game-skip",()=>{if(socket.role==="music-controller")finishMusicQuestion()});
socket.on("bingo-claim", (data) => {
        if (socket.role !== "player" || currentState.bingoWinner) return;
        const name = String(data && data.name || "A player").trim().slice(0,32) || "A player";
        const card = data && data.card;
        const marked = new Set((data && Array.isArray(data.marked) ? data.marked : []).map(String));
        const called = new Set(Array.isArray(currentState.bingoCalled) ? currentState.bingoCalled.map(Number) : []);
        if (!Array.isArray(card) || card.length !== 5 || card.some(col => !Array.isArray(col) || col.length !== 5)) return;
        const isMarked = n => n === "FREE" || (marked.has(String(n)) && called.has(Number(n)));
        let valid = false, type = currentState.bingoRound === 2 ? "One Row" : "Full House";
        if (currentState.bingoRound === 2) {
            for (let row=0; row<5; row++) if (card.every(col => isMarked(col[row]))) valid = true;
        } else {
            valid = card.every(col => col.every(isMarked));
        }
        if (!valid) { socket.emit("bingo-claim-rejected", { message: "Your card does not yet have the winning pattern for this round." }); return; }
        currentState.bingoWinner = name;
        currentState.bingoWinnerType = type;
        io.emit("bingo-winner", { name, type, round: currentState.bingoRound });
        io.emit("display-settings", currentState);
    });

    socket.on("bingo-admin-winner", (data) => {
        if (socket.role !== "controller") return;
        const name = String(data && data.name || "A player").trim().slice(0,32) || "A player";
        const type = String(data && data.type || "BINGO").slice(0,32);
        currentState.bingoWinner = name;
        currentState.bingoWinnerType = type;
        io.emit("bingo-winner", { name, type, round: currentState.bingoRound });
        io.emit("display-settings", currentState);
    });

    socket.on("animation-mode", (data) => {
        if (socket.role !== "controller") return;
        const mode = Number(data && data.mode);
        if (!Number.isInteger(mode) || mode < 0 || mode > 9) return;
        currentState.mode = mode;
        io.emit("animation-mode", { mode });
    });

    socket.on("animation-auto", (data) => {
        if (socket.role !== "controller") return;
        currentState.auto = Boolean(data && data.enabled);
        io.emit("animation-auto", { enabled: currentState.auto });
    });

    socket.on("reset-display", () => {
        if (socket.role !== "controller") return;

        currentState = {
            image: null,
            audioLevel: 0,
            scale: 1,
            rotation: 0,
            mode: 0,
            auto: true,
            speed: 1,
            intensity: 1,
            brightness: 1,
            color: "#ff9800",
            effect: "none",
            audioReactive: true,
            lights: true,
            message: "",
            messageVisible: false,
            announcement: "",
            announcementVisible: false,
            screensaver: false,
            timerMode: "none",
            timerRunning: false,
            timerDuration: 0,
            timerStartedAt: 0,
            timerElapsed: 0,
            halloweenActive: false,
            halloweenScores: [0,0,0],
            halloweenSides: 2,
            halloweenNames: ["Side 1","Side 2","Side 3"],
            bingoActive: false,
            bingoNumber: 0,
            bingoCalled: [],
            bingoWinner: "",
            bingoWinnerType: "",
            bingoRound: 1,
            bingoLastCall: 0
        };

        io.emit("reset-display");
    });

    socket.on("display-ping", () => {
        socket.emit("display-pong", {
            time: Date.now()
        });
    });

    socket.on("disconnect", (reason) => {
        console.log("Socket disconnected:", socket.id, reason);

        if (socket.role === "controller") {
            controllers = Math.max(0, controllers - 1);
        }

        if (socket.role === "viewer") {
            viewers = Math.max(0, viewers - 1);
        }
        if(socket.role==="music-player"&&musicSession){musicSession.players.delete(socket.id);emitMusicState();}

        sendConnectionStatus();
    });
});

function sendConnectionStatus() {
    io.emit("connection-status", {
        controllers,
        viewers
    });
}

server.listen(PORT, "0.0.0.0", () => {
    console.log("=================================");
    console.log("Rohans Web TV Display Server");
    console.log("Port:", PORT);
    console.log("Index:", path.join(PUBLIC_DIR, "index.html"));
    console.log("Viewer:", path.join(PUBLIC_DIR, "viewer.html"));
    console.log("Editor:", path.join(PUBLIC_DIR, "editor.html"));
    console.log("=================================");
});

process.on("uncaughtException", (error) => {
    console.error("Uncaught exception:", error);
});

process.on("unhandledRejection", (error) => {
    console.error("Unhandled rejection:", error);
});
