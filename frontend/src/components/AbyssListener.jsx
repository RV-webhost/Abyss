import api from '../services/api';
import React, { useState, useRef, useEffect } from 'react';

const AbyssListener = ({ liveContextRef }) => {
    const [isListening, setIsListening] = useState(false);
    const [statusMessage, setStatusMessage] = useState('Standby');
    const [error, setError] = useState('');
    const dialog = useRef(null);
    
    const [liveTranscript, setLiveTranscript] = useState('');
    const [interimTranscript, setInterimTranscript] = useState(''); 
    
    const streamRef = useRef(null);
    const socketRef = useRef(null);
    const mediaRecorderRef = useRef(null);
    
    // Auto-scroll ref
    const transcriptEndRef = useRef(null);

    // Auto-scroll effect
    useEffect(() => {
        if (transcriptEndRef.current) {
            const container = transcriptEndRef.current.parentElement;
            container.scrollTop = container.scrollHeight;
        }
    }, [liveTranscript, interimTranscript]);

    useEffect(() => {
        return () => {
            killAllConnections(false); 
        };
    }, []);

    const handleConnectClick = () => {
        if (!navigator.mediaDevices?.getDisplayMedia || !window.MediaRecorder) {
            setError('Tab audio capture is unavailable here. Use a supported desktop browser over HTTPS. Video and chat still work.');
            return;
        }
        dialog.current.showModal();
    };

    const getSupportedMimeType = () => {
        const types = [
            'audio/webm;codecs=opus',
            'audio/ogg;codecs=opus',
            'audio/mp4',
            'audio/webm'
        ];
        for (const type of types) {
            if (MediaRecorder.isTypeSupported(type)) {
                return type;
            }
        }
        return ''; 
    };

    const startCapture = async () => {
        dialog.current.close();
        setError('');
        setStatusMessage('Waiting for user permission...');
        setLiveTranscript('');
        setInterimTranscript('');
        
        if (liveContextRef) liveContextRef.current = '';

        try {
            const stream = await navigator.mediaDevices.getDisplayMedia({
                video: true, 
                audio: {
                    echoCancellation: false,
                    noiseSuppression: false,
                    autoGainControl: false
                }
            });

            const audioTracks = stream.getAudioTracks();
            if (audioTracks.length === 0) {
                stream.getTracks().forEach(track => track.stop());
                setError('The shared screen has no audio. Choose a browser tab and enable tab audio if available. Video and chat still work.');
                setStatusMessage('Failed.');
                return;
            }

            streamRef.current = stream;
            setIsListening(true);
            setStatusMessage(`Live AI Tracking: ${audioTracks[0].label}`);

            // 🚨 BUG FIX: Isolate the audio track so video frames don't flood the websocket
            const audioOnlyStream = new MediaStream(audioTracks);

            // 🚨 BUG FIX: Added keepalive, punctuate, vad_events, and utterance_end_ms
            const wsUrl = 'wss://api.deepgram.com/v1/listen?model=nova-2&smart_format=true&interim_results=true&endpointing=300&keepalive=true&punctuate=true&vad_events=true&utterance_end_ms=1000';
            
            const grant = await api.post('/transcription/token', {}, { signal: AbortSignal.timeout(12000) });
            if (streamRef.current !== stream) return;
            if (!grant.success || !grant.access_token) {
                throw new Error(grant.message || 'Transcription temporarily unavailable.');
            }
            const socket = new WebSocket(wsUrl, ['bearer', grant.access_token]);
            socketRef.current = socket;

            socket.onopen = () => {
                if (socketRef.current !== socket) return;
                setStatusMessage(`Live Tracking Active`);
                
                const mimeType = getSupportedMimeType();
                const options = mimeType ? { mimeType } : undefined;
                    
                const mediaRecorder = new MediaRecorder(audioOnlyStream, options); 
                mediaRecorderRef.current = mediaRecorder;
                
                mediaRecorder.ondataavailable = (event) => {
                    // 🚨 BUG FIX: Magic number removed, using WebSocket.OPEN
                    if (event.data.size > 0 && socket.readyState === WebSocket.OPEN) {
                        socket.send(event.data);
                    }
                };
                
                mediaRecorder.start(250); 
            };

            socket.onmessage = (message) => {
                try {
                    const received = JSON.parse(message.data);
                    const transcript = received.channel?.alternatives[0]?.transcript;
                    
                    if (transcript) {
                        if (received.is_final) {
                            setLiveTranscript(prev => {
                                // 🚨 BUG FIX: Prevent leading space when prev is empty
                                const newText = prev ? prev + " " + transcript : transcript;
                                if(liveContextRef) liveContextRef.current = newText;
                                return newText;
                            });
                            setInterimTranscript('');
                        } else {
                            setInterimTranscript(transcript);
                        }
                    }
                } catch {
                    // Silently ignore single malformed frames to prevent crash
                }
            };

            socket.onclose = (event) => {
                if (socketRef.current !== socket) return;
                if (event.code !== 1000 && event.code !== 1005) {
                    console.warn("Transcription socket closed", event.code);
                    setError("Connection to AI Engine dropped by server.");
                }
                killAllConnections(false);
            };

            socket.onerror = () => {
                if (socketRef.current !== socket) return;
                setError("Connection to AI Engine lost.");
            };

            // 🚨 BUG FIX: Safely listen for any track ending natively
            stream.getTracks().forEach(track => {
                track.onended = () => {
                    killAllConnections(true);
                };
            });

        } catch (err) {
            killAllConnections(false);
            // 🚨 BUG FIX: Differentiate between User Denial and real errors
            if (err.name === 'NotAllowedError') {
                setError("Permission denied. You must select a tab to share.");
            } else {
                setError(err.message || "Capture failed.");
            }
            setStatusMessage('Standby');
            setIsListening(false);
        }
    };

    const killAllConnections = (resetErrorState = true) => {
        try {
            if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
                mediaRecorderRef.current.stop();
            }
            if (socketRef.current && socketRef.current.readyState <= WebSocket.OPEN) {
                socketRef.current.close(1000); 
            }
            if (streamRef.current) {
                streamRef.current.getTracks().forEach(track => track.stop());
            }
        } catch {
            console.warn("Capture cleanup failed.");
        } finally {
            streamRef.current = null;
            socketRef.current = null;
            mediaRecorderRef.current = null;
            
            setIsListening(false);
            setStatusMessage('Session Ended');
            if (resetErrorState) setError('');
        }
    };

    return (
        <div className="h-full flex flex-col p-4 bg-gray-900 text-gray-100 font-sans relative">
            
            <dialog ref={dialog} aria-labelledby="capture-title" className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-xl border border-red-500 bg-gray-900 text-white p-5 backdrop:bg-gray-950/90">
                        <h3 id="capture-title" className="text-xl font-bold mb-4">Share tab audio</h3>
                        <p className="text-sm text-gray-300 mb-4 leading-relaxed">
                            To allow Abyss to hear the lecture, you must do the following on the next screen:
                        </p>
                        <ol className="text-sm text-gray-300 list-decimal pl-5 mb-6 space-y-2">
                            <li>Select the <strong>browser tab</strong> option.</li>
                            <li>Click the current Abyss tab to select it.</li>
                            <li className="text-red-400 font-bold">Toggle "Also share tab audio" ON at the bottom.</li>
                        </ol>
                        <div className="flex flex-wrap gap-3 justify-end">
                            <button onClick={() => dialog.current.close()} className="text-sm text-gray-300 hover:text-white transition">Cancel</button>
                            <button onClick={startCapture} className="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded font-bold shadow-lg shadow-red-500/30 transition">I Understand, Start</button>
                        </div>
            </dialog>

            <div className="flex flex-wrap gap-2 justify-between items-center mb-2">
                <h2 className="font-semibold text-lg flex items-center gap-2 text-red-500">
                    <span className={`w-2 h-2 rounded-full ${isListening ? 'bg-green-500 animate-pulse' : 'bg-gray-500'}`}></span>
                    Live Context Extractor
                </h2>
                {!isListening ? (
                    <button onClick={handleConnectClick} className="bg-red-600 hover:bg-red-700 text-white px-4 py-1.5 rounded-lg text-sm font-bold transition shadow-lg shadow-red-500/20">Connect Video</button>
                ) : (
                    <button onClick={() => killAllConnections(true)} className="bg-gray-700 hover:bg-gray-600 text-white px-4 py-1.5 rounded-lg text-sm font-bold transition">Disconnect</button>
                )}
            </div>

            <div className="text-xs text-gray-400 mb-2">Status: <span className="text-gray-200">{statusMessage}</span></div>
            {error && <div role="alert" className="text-sm text-red-300 font-bold mb-2">{error}</div>}

            <div className="min-h-20 flex-1 bg-gray-950 border border-gray-800 rounded-lg p-4 overflow-y-auto font-mono text-sm leading-relaxed text-green-400 shadow-inner">
                {liveTranscript || interimTranscript ? (
                    <>
                        <span>{liveTranscript}</span>
                        <span className="text-green-300 ml-1">{interimTranscript}</span>
                        {/* 🚨 BUG FIX: Auto-scroll anchor */}
                        <div ref={transcriptEndRef} />
                    </>
                ) : "Awaiting video connection... (Click 'Connect Video' to begin)"}
            </div>
        </div>
    );
};

export default AbyssListener;
