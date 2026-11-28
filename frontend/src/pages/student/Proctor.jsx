import { useEffect, useRef, useState } from "react";
import { Camera, Mic, ScanFace, ShieldAlert, CheckCircle2, XCircle, Smartphone, Maximize, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Logo, Spinner } from "@/components/app/common";
import { createProctor, mediaErrorText, requestMedia } from "@/lib/proctor";

const RULES = [
  [UserCheck, "It must be you", "A photo from your camera is checked against your profile photo before the test starts."],
  [Camera, "Camera stays on", "Only you may be in the frame. A second person stops the test."],
  [ScanFace, "Stay in view", "Keep your face in the frame and look at the screen. Looking away or leaving stops the test."],
  [Smartphone, "No phone", "A mobile phone seen by the camera stops the test."],
  [Mic, "Stay silent", "Any voice near you, including one from a phone, stops the test."],
  [Maximize, "Stay on this page", "The test runs in full screen. Switching tabs or windows, or leaving full screen, stops the test."],
  [ShieldAlert, "A stopped test is malpractice", "It is scored on the answers so far, marked failed, and the company sees a photo of that moment."],
];

export function warning(s) {
  if (!s) return "Starting…";
  if (s.camOff) return "Camera is off";
  if (s.micOff) return "Microphone is off";
  if (s.faces > 1) return "Another person is in view";
  if (s.phone) return "Mobile phone in view";
  if (s.faces === 0) return "Face not visible";
  if (s.away) return "Look at the screen";
  if (s.voice) return "Voice detected";
  return null;
}

const Check = ({ ok, label, testid }) => (
  <li className={`flex items-center gap-2 text-sm ${ok ? "text-emerald-700" : "text-red-700"}`} data-testid={testid} data-ok={ok}>
    {ok ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />} {label}
  </li>
);

function ReadyCheck({ proctor, onStart, note }) {
  const [s, setS] = useState(null);
  const video = useRef(null);
  useEffect(() => {
    video.current.srcObject = proctor.stream;
    return proctor.subscribe(setS);
  }, [proctor]);
  const ok = !warning(s);
  return (
    <div className="grid gap-6 sm:grid-cols-[280px_1fr]" data-testid="proctor-ready">
      <video ref={video} autoPlay muted playsInline className="aspect-[4/3] w-full -scale-x-100 rounded-lg bg-slate-900 object-cover" data-testid="proctor-preview" />
      <div>
        <p className="font-medium text-[#0f1f4b]">Check before you start</p>
        <ul className="mt-3 space-y-2">
          <Check ok={!!s && !s.camOff && !s.micOff} label="Camera and microphone are on" testid="proctor-check-devices" />
          <Check ok={s?.faces === 1} label={s?.faces > 1 ? "More than one person is in view" : s?.faces === 1 ? "Only you are in view" : "Your face is not visible"} testid="proctor-check-face" />
          <Check ok={s?.faces === 1 && !s.away} label="You are looking at the screen" testid="proctor-check-gaze" />
          <Check ok={!!s && !s.phone} label={s?.phone ? "A mobile phone is in view" : "No phone in view"} testid="proctor-check-phone" />
          <Check ok={!!s && !s.voice} label={s?.voice ? "A voice is being heard" : "The room is quiet"} testid="proctor-check-voice" />
        </ul>
        <Button className="mt-6 bg-[#7c3aed] hover:bg-[#6d28d9]" disabled={!ok} onClick={onStart} data-testid="proctor-start-button">Start test in full screen</Button>
        {!ok && <p className="mt-2 text-xs text-muted-foreground">The test starts once every check is green.</p>}
        {note && <p className="mt-2 text-sm text-red-700" data-testid="proctor-fullscreen-error">{note}</p>}
      </div>
    </div>
  );
}

export function ProctorGate({ onReady, onCancel }) {
  const [phase, setPhase] = useState("intro");
  const [pct, setPct] = useState(0);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const proctor = useRef(null);
  const handed = useRef(false);

  useEffect(() => () => {
    if (!handed.current) proctor.current?.stop();
  }, []);

  const begin = async () => {
    setPhase("asking");
    let stream;
    try {
      stream = await requestMedia();
    } catch (e) {
      setError(mediaErrorText(e));
      setPhase("blocked");
      return;
    }
    setPhase("loading");
    try {
      proctor.current = await createProctor(stream, setPct);
      setPhase("ready");
    } catch (e) {
      stream.getTracks().forEach((track) => track.stop());
      setError("The exam monitor could not be downloaded. Check your internet connection, then try again.");
      setPhase("blocked");
    }
  };

  const start = async () => {
    if (document.fullscreenEnabled) {
      try {
        await document.documentElement.requestFullscreen();
      } catch (e) {
        setNote("Full screen could not be started. Allow full screen for this site, then try again.");
        return;
      }
    }
    handed.current = true;
    onReady(proctor.current);
  };

  return (
    <div className="min-h-screen bg-background" data-testid="proctor-gate">
      <header className="border-b bg-white"><div className="mx-auto flex h-16 max-w-3xl items-center px-4"><Logo to="#" /></div></header>
      <div className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="text-3xl font-semibold tracking-tight text-[#0f1f4b]">This test is monitored</h1>
        <p className="mt-2 text-sm text-muted-foreground">The monitor downloads to this device and runs here. One photo is sent when you start, to check it is you, and one more only if the test is stopped. No video or audio is recorded.</p>
        <div className="pm-card mt-8 p-6">
          {phase === "ready" ? <ReadyCheck proctor={proctor.current} onStart={start} note={note} /> : (
            <>
              <ul className="space-y-4">
                {RULES.map(([Icon, title, text]) => (
                  <li key={title} className="flex gap-3">
                    <Icon className="mt-0.5 h-5 w-5 shrink-0 text-[#7c3aed]" />
                    <span className="text-sm"><span className="font-medium text-[#0f1f4b]">{title}</span><span className="block text-slate-600">{text}</span></span>
                  </li>
                ))}
              </ul>
              {phase === "blocked" && <p className="mt-6 rounded-lg bg-red-50 p-3 text-sm text-red-700" data-testid="proctor-blocked">{error}</p>}
              {phase === "loading" && (
                <div className="mt-6" data-testid="proctor-loading">
                  <p className="mb-2 text-sm text-slate-700">Downloading the exam monitor to this device… <span className="tabular-nums" data-testid="proctor-progress">{pct}%</span></p>
                  <Progress value={pct} />
                  <p className="mt-2 text-xs text-muted-foreground">It is saved on this device, so your next test starts faster.</p>
                </div>
              )}
              {phase !== "loading" && (
                <div className="mt-6 flex flex-wrap gap-3">
                  <Button className="bg-[#0f1f4b]" disabled={phase === "asking"} onClick={begin} data-testid="proctor-allow-button">
                    {phase === "asking" && <Spinner />} {phase === "blocked" ? "Try again" : "Allow camera and microphone"}
                  </Button>
                  <Button variant="outline" onClick={onCancel} data-testid="proctor-cancel-button">Go back</Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function ProctorTile({ proctor }) {
  const [s, setS] = useState(null);
  const video = useRef(null);
  useEffect(() => {
    video.current.srcObject = proctor.stream;
    return proctor.subscribe(setS);
  }, [proctor]);
  const warn = warning(s);
  return (
    <div className="fixed bottom-4 left-4 z-30 w-32 overflow-hidden rounded-lg border bg-white shadow-lg sm:w-44" data-testid="proctor-tile">
      <video ref={video} autoPlay muted playsInline className="aspect-[4/3] w-full -scale-x-100 bg-slate-900 object-cover" />
      <p className={`flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium ${warn ? "bg-red-50 text-red-700" : "text-emerald-700"}`} data-testid="proctor-status">
        <span className={`h-2 w-2 rounded-full ${warn ? "bg-red-500" : "bg-emerald-500"}`} /> {warn || "Monitoring"}
      </p>
    </div>
  );
}
