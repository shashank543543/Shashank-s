import { useEffect, useRef, useState } from "react";
import { Camera, EyeOff, AlertTriangle, ShieldCheck, RefreshCw } from "lucide-react";

interface CameraDetectorProps {
  onCountChange: (count: number) => void;
  onCameraError: (error: string | null) => void;
}

declare global {
  interface Window {
    tf?: any;
    blazeface?: any;
  }
}

export default function CameraDetector({ onCountChange, onCameraError }: CameraDetectorProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  
  const [modelLoaded, setModelLoaded] = useState(false);
  const [modelLoading, setModelLoading] = useState(false);
  const [permissionGranted, setPermissionGranted] = useState(false);
  const [activeCount, setActiveCount] = useState<number | null>(null);
  const [scanning, setScanning] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  // Stability counters to prevent flickering warnings
  const lastCountsRef = useRef<number[]>([]);
  const detectionLoopRef = useRef<number | null>(null);
  const blazefaceModelRef = useRef<any>(null);

  // 1. Initialize and Load BlazeFace
  useEffect(() => {
    let checkAttempts = 0;
    
    const initModel = async () => {
      if (window.blazeface && window.tf) {
        try {
          setModelLoading(true);
          // Set backend to CPU or WebGL
          if (window.tf.getBackend() === "") {
            await window.tf.setBackend("webgl");
          }
          const loadedModel = await window.blazeface.load();
          blazefaceModelRef.current = loadedModel;
          setModelLoaded(true);
          setModelLoading(false);
          console.log("BlazeFace model loaded successfully.");
        } catch (err: any) {
          console.error("Error initializing BlazeFace model:", err);
          setErrorText("Failed to initialize face detection model.");
          onCameraError("Failed to load face detection library.");
          setModelLoading(false);
        }
      } else {
        checkAttempts++;
        if (checkAttempts < 30) {
          // Retry in 200ms
          setTimeout(initModel, 200);
        } else {
          setErrorText("TensorFlow scripts not loaded yet. Please refresh.");
          onCameraError("TensorFlow scripts timed out.");
        }
      }
    };

    initModel();

    return () => {
      if (detectionLoopRef.current) {
        cancelAnimationFrame(detectionLoopRef.current);
      }
    };
  }, [onCameraError]);

  // 2. Start Camera Stream
  const startCamera = async () => {
    setErrorText(null);
    onCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 320 },
          height: { ideal: 240 },
          facingMode: "user"
        },
        audio: false,
      });
      
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
        setPermissionGranted(true);
        setScanning(true);
      }
    } catch (err: any) {
      console.error("Camera access error:", err);
      let errMsg = "Camera access denied. Please grant permission.";
      if (err.name === "NotReadableError" || err.name === "TrackStartError") {
        errMsg = "Camera is already in use by another application.";
      }
      setErrorText(errMsg);
      onCameraError(errMsg);
    }
  };

  // Start camera automatically once model is loaded
  useEffect(() => {
    if (modelLoaded) {
      startCamera();
    }
    // Clean up video tracks on unmount
    return () => {
      if (videoRef.current && videoRef.current.srcObject) {
        const stream = videoRef.current.srcObject as MediaStream;
        stream.getTracks().forEach(track => track.stop());
      }
    };
  }, [modelLoaded]);

  // 3. Main Face Detection & Anonymized Radar Rendering Loop
  useEffect(() => {
    if (!permissionGranted || !modelLoaded || !scanning) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let localLoopId: number;
    let frameCount = 0;
    let radarSweepAngle = 0;

    const detectAndDraw = async () => {
      if (!scanning || video.paused || video.ended) {
        localLoopId = requestAnimationFrame(detectAndDraw);
        return;
      }

      // Check if video is ready
      if (video.readyState === video.HAVE_ENOUGH_DATA) {
        // Sync canvas aspect ratio with video
        if (canvas.width !== video.videoWidth) {
          canvas.width = video.videoWidth || 320;
          canvas.height = video.videoHeight || 240;
        }

        const model = blazefaceModelRef.current;
        let detectedCount = 0;
        let faces: any[] = [];

        // Run ML model every 3 frames (~100ms) to prevent UI lag and minimize CPU load
        if (frameCount % 3 === 0 && model) {
          try {
            faces = await model.estimateFaces(video, false);
            detectedCount = faces.length;

            // Stability filtering (debouncing): Keep last 5 detection counts
            const counts = lastCountsRef.current;
            counts.push(detectedCount);
            if (counts.length > 5) {
              counts.shift();
            }

            // Determine stable count (most common count in the last 5 frames)
            const countFrequency: { [key: number]: number } = {};
            counts.forEach(c => {
              countFrequency[c] = (countFrequency[c] || 0) + 1;
            });
            let stableCount = detectedCount;
            let maxFreq = 0;
            Object.entries(countFrequency).forEach(([c, freq]) => {
              if (freq > maxFreq) {
                maxFreq = freq;
                stableCount = parseInt(c, 10);
              }
            });

            if (stableCount !== activeCount) {
              setActiveCount(stableCount);
              onCountChange(stableCount);
            }
          } catch (err) {
            console.error("Detection error:", err);
          }
        }

        frameCount++;

        // --- DRAW ANONYMOUS RADAR SCANNER ---
        // Clear canvas with a sleek dark futuristic security gradient
        ctx.fillStyle = "#020617"; // slate-950
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Draw radial concentric circles (Radar background)
        const centerX = canvas.width / 2;
        const centerY = canvas.height / 2;
        const maxRadius = Math.min(canvas.width, canvas.height) * 0.45;

        ctx.strokeStyle = "rgba(16, 185, 129, 0.1)"; // emerald-500 opacity 0.1
        ctx.lineWidth = 1;
        for (let r = maxRadius * 0.25; r <= maxRadius; r += maxRadius * 0.25) {
          ctx.beginPath();
          ctx.arc(centerX, centerY, r, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Draw radar crosshairs
        ctx.strokeStyle = "rgba(16, 185, 129, 0.15)";
        ctx.beginPath();
        ctx.moveTo(centerX - maxRadius, centerY);
        ctx.lineTo(centerX + maxRadius, centerY);
        ctx.moveTo(centerX, centerY - maxRadius);
        ctx.lineTo(centerX, centerY + maxRadius);
        ctx.stroke();

        // Draw radar glowing sweep line (spinning)
        radarSweepAngle += 0.04;
        const sweepEndX = centerX + Math.cos(radarSweepAngle) * maxRadius;
        const sweepEndY = centerY + Math.sin(radarSweepAngle) * maxRadius;
        
        ctx.strokeStyle = "rgba(16, 185, 129, 0.4)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(centerX, centerY);
        ctx.lineTo(sweepEndX, sweepEndY);
        ctx.stroke();

        // Draw a glowing trail sweep effect
        const gradient = ctx.createRadialGradient(centerX, centerY, 5, centerX, centerY, maxRadius);
        gradient.addColorStop(0, "rgba(16, 185, 129, 0.05)");
        gradient.addColorStop(1, "rgba(16, 185, 129, 0)");
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(centerX, centerY, maxRadius, 0, Math.PI * 2);
        ctx.fill();

        // Render Biometric Face Stencils if detected (Anonymized targets, NEVER drawing original video)
        if (activeCount !== null && activeCount > 0 && faces.length > 0) {
          faces.forEach((face, idx) => {
            const [x1, y1] = face.topLeft;
            const [x2, y2] = face.bottomRight;
            const w = x2 - x1;
            const h = y2 - y1;
            const fX = x1 + w / 2;
            const fY = y1 + h / 2;
            const radius = Math.max(w, h) / 2;

            // Pulse color depending on privacy guidelines (emerald green if exactly 1 person, urgent warning red if > 1)
            const isOk = activeCount === 1;
            const glowColor = isOk ? "rgba(16, 185, 129, 0.85)" : "rgba(239, 68, 68, 0.85)"; // emerald vs red
            const outlineColor = isOk ? "rgba(16, 185, 129, 0.3)" : "rgba(239, 68, 68, 0.3)";
            
            // Draw glowing outer biometric bounding target
            ctx.strokeStyle = glowColor;
            ctx.lineWidth = 2;
            
            // Pulsing circle
            const pulse = 1 + Math.sin(Date.now() / 150) * 0.06;
            ctx.beginPath();
            ctx.arc(fX, fY, radius * pulse, 0, Math.PI * 2);
            ctx.stroke();

            // Draw target stencils / corner bracket lines
            const pad = radius * 0.2;
            ctx.strokeStyle = glowColor;
            ctx.lineWidth = 3;
            
            // Top-left bracket
            ctx.beginPath();
            ctx.moveTo(fX - radius - pad, fY - radius);
            ctx.lineTo(fX - radius, fY - radius);
            ctx.lineTo(fX - radius, fY - radius - pad);
            ctx.stroke();

            // Top-right bracket
            ctx.beginPath();
            ctx.moveTo(fX + radius + pad, fY - radius);
            ctx.lineTo(fX + radius, fY - radius);
            ctx.lineTo(fX + radius, fY - radius - pad);
            ctx.stroke();

            // Bottom-left bracket
            ctx.beginPath();
            ctx.moveTo(fX - radius - pad, fY + radius);
            ctx.lineTo(fX - radius, fY + radius);
            ctx.lineTo(fX - radius, fY + radius + pad);
            ctx.stroke();

            // Bottom-right bracket
            ctx.beginPath();
            ctx.moveTo(fX + radius + pad, fY + radius);
            ctx.lineTo(fX + radius, fY + radius);
            ctx.lineTo(fX + radius, fY + radius + pad);
            ctx.stroke();

            // Draw text tag near face target
            ctx.fillStyle = isOk ? "#10b981" : "#ef4444";
            ctx.font = "bold 10px monospace";
            ctx.fillText(
              `TARGET_0${idx + 1} [CONF: ${Math.round((face.probability ? face.probability[0] : 0.99) * 100)}%]`, 
              fX - radius, 
              fY - radius - 12
            );

            // Draw landmarks (eyes, nose, mouth) with tiny scanning dots
            if (face.landmarks) {
              ctx.fillStyle = glowColor;
              face.landmarks.forEach((pt: number[]) => {
                ctx.beginPath();
                ctx.arc(pt[0], pt[1], 2, 0, Math.PI * 2);
                ctx.fill();
              });
            }
          });
        }

        // Draw screen scanline overlay
        ctx.fillStyle = "rgba(16, 185, 129, 0.015)";
        for (let i = 0; i < canvas.height; i += 4) {
          ctx.fillRect(0, i, canvas.width, 1);
        }

        // Draw HUD status overlay
        ctx.fillStyle = "rgba(16, 185, 129, 0.75)";
        ctx.font = "9px monospace";
        ctx.fillText("SYS_SECURE_FEED: OK", 10, 15);
        ctx.fillText("ANONYMIZER_SHIELD: ACTIVE", 10, 28);
        ctx.fillText(`COUNT: ${activeCount !== null ? activeCount : "INIT"}`, 10, 41);
      }

      localLoopId = requestAnimationFrame(detectAndDraw);
    };

    localLoopId = requestAnimationFrame(detectAndDraw);
    detectionLoopRef.current = localLoopId;

    return () => {
      if (localLoopId) cancelAnimationFrame(localLoopId);
    };
  }, [permissionGranted, modelLoaded, scanning, activeCount]);

  return (
    <div id="camera-detector-container" className="flex flex-col gap-3">
      {/* Hidden local video element - strictly not visible to enforce privacy */}
      <video
        ref={videoRef}
        className="hidden"
        playsInline
        muted
        width="320"
        height="240"
      />

      <div className="relative overflow-hidden rounded-xl bg-slate-950 border border-slate-800 shadow-inner flex items-center justify-center aspect-video max-w-sm mx-auto w-full">
        {/* Anonymized Biometric Scanning Viewport */}
        <canvas
          ref={canvasRef}
          className="w-full h-full block object-cover"
        />

        {/* Loading Overlay */}
        {(!modelLoaded || modelLoading) && (
          <div className="absolute inset-0 bg-slate-950 flex flex-col items-center justify-center text-center p-4">
            <RefreshCw className="h-8 w-8 text-emerald-500 animate-spin mb-2" />
            <p className="text-xs font-mono text-slate-400">LOADING AI PRESENCE SHIELD...</p>
            <p className="text-[10px] text-slate-500 mt-1">Downloading face tracking weights locally</p>
          </div>
        )}

        {/* Permission Request Overlay */}
        {modelLoaded && !permissionGranted && !errorText && (
          <div className="absolute inset-0 bg-slate-950 flex flex-col items-center justify-center text-center p-4">
            <Camera className="h-8 w-8 text-amber-500 animate-pulse mb-2" />
            <p className="text-xs font-semibold text-slate-200">Camera Access Required</p>
            <p className="text-[10px] text-slate-400 max-w-[200px] mt-1 mb-3 leading-relaxed">
              Required to verify you are alone in the room. Your video is never sent or saved.
            </p>
            <button
              id="btn-enable-camera"
              onClick={startCamera}
              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white rounded text-xs font-medium tracking-wide transition-all shadow-md shadow-emerald-950"
            >
              Enable Camera
            </button>
          </div>
        )}

        {/* Error State Overlay */}
        {errorText && (
          <div className="absolute inset-0 bg-slate-950 flex flex-col items-center justify-center text-center p-4">
            <EyeOff className="h-8 w-8 text-rose-500 mb-2" />
            <p className="text-xs font-semibold text-rose-400">Camera Shield Inactive</p>
            <p className="text-[10px] text-slate-400 max-w-[240px] mt-1 mb-3 leading-relaxed">
              {errorText}
            </p>
            <button
              id="btn-retry-camera"
              onClick={startCamera}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-xs font-mono border border-slate-700 transition"
            >
              Retry Connection
            </button>
          </div>
        )}
      </div>

      {/* Visual Camera Status Indicator */}
      <div id="camera-status-indicator" className="w-full">
        {activeCount === null ? (
          <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl text-slate-400 flex items-center gap-2.5">
            <RefreshCw className="h-4 w-4 animate-spin text-slate-400" />
            <span className="text-xs font-medium">Initializing scanning feed...</span>
          </div>
        ) : activeCount === 1 ? (
          <div className="p-3.5 bg-emerald-950/40 border border-emerald-900/60 rounded-xl text-emerald-400 flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <span className="text-xs font-bold uppercase tracking-wider">1 Person Detected</span>
            </div>
            <p className="text-[11px] text-emerald-500/90 leading-relaxed">
              Camera is active. You are alone and secure. You're good to chat!
            </p>
          </div>
        ) : activeCount === 0 ? (
          <div className="p-3.5 bg-rose-950/40 border border-rose-900/60 rounded-xl text-rose-400 flex flex-col gap-1">
            <div className="flex items-center gap-2 animate-pulse">
              <AlertTriangle className="h-4 w-4 text-rose-500 shrink-0" />
              <span className="text-xs font-bold uppercase tracking-wider">No Person Detected</span>
            </div>
            <p className="text-[11px] text-rose-500/90 leading-relaxed">
              You must be in front of the camera to view messages and chat.
            </p>
          </div>
        ) : (
          <div className="p-3.5 bg-rose-950/50 border border-rose-800/80 rounded-xl text-rose-400 flex flex-col gap-1 animate-pulse">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-rose-500 shrink-0 animate-bounce" />
              <span className="text-xs font-bold uppercase tracking-wider">Multiple People Detected ({activeCount})</span>
            </div>
            <p className="text-[11px] text-rose-500/90 leading-relaxed">
              SECURITY PROTOCOL VIOLATION: More than one person is in camera range. Chat is suspended.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
