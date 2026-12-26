import { readChat } from '../services/chat';
import { useState, useEffect, useRef } from "react";
import api from '../services/api';
import { useAuth } from "../context/useAuth";
import AbyssListener from '../components/AbyssListener';

import MicroQuiz from '../components/MicroQuiz'; 

import ReactMarkdown from 'react-markdown';
import { markdownPlugins, parseQuiz } from '../services/markdown';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';

const MessageParser = ({ text }) => {
  if (!text) return null;

  const quiz = parseQuiz(text);
  const quizData = quiz?.questions;
  const cleanText = quiz?.remaining ?? text;

  const imgRegex = "\\[Im" + "age of (.*?)\\]";
  const parts = cleanText.split(new RegExp(imgRegex, "g"));

  return (
    <div className="text-sm">
      {parts.map((part, index) => {
        if (index % 2 === 0) {
          return (
            <div key={`text-${index}`} className="whitespace-pre-wrap leading-relaxed [&>ul]:list-disc [&>ul]:ml-5 [&>ul]:my-2 [&>ol]:list-decimal [&>ol]:ml-5 [&>ol]:my-2 [&>blockquote]:border-l-4 [&>blockquote]:border-red-500 [&>blockquote]:pl-3 [&>blockquote]:italic [&>blockquote]:my-3 [&>blockquote]:bg-gray-900 [&>blockquote]:py-2 [&>blockquote]:rounded-r [&_strong]:text-red-400 [&_u]:text-white [&_u]:underline [&_u]:decoration-red-500 [&_u]:underline-offset-4">
              <ReactMarkdown rehypePlugins={markdownPlugins} components={{
                  code({inline, className, children}) {
                    const match = /language-(\w+)/.exec(className || '');
                    return !inline && match ? (
                      <div className="my-4 rounded-md overflow-hidden shadow-lg border border-gray-700">
                        <div className="bg-gray-800 text-gray-400 text-xs px-4 py-1.5 font-mono uppercase border-b border-gray-700 flex justify-between"><span>{match[1]}</span></div>
                        <SyntaxHighlighter style={vscDarkPlus} language={match[1]} PreTag="div" customStyle={{ margin: 0, padding: '1rem', background: '#0d1117', fontSize: '0.85rem' }}>{String(children).replace(/\n$/, '')}</SyntaxHighlighter>
                      </div>
                    ) : (<code className="bg-gray-800 text-red-300 px-1.5 py-0.5 rounded font-mono text-[0.8rem]">{children}</code>);
                  }
                }}>{part}</ReactMarkdown>
            </div>
          );
        } else {
          return (
            <div key={`img-${index}`} className="my-3 p-3 bg-gray-950 border border-gray-700 rounded-lg shadow-inner flex flex-col gap-2">
              <span className="text-xs text-gray-400 font-mono">⚡ Visual Request: <strong className="text-gray-200">{part}</strong></span>
              <div className="h-32 w-full bg-gray-800 animate-pulse flex items-center justify-center rounded border border-gray-700"><span className="text-gray-500 text-xs">[ Image UI Placeholder ]</span></div>
            </div>
          );
        }
      })}

      {/* 🚨 THE CLEAN COMPONENT CALL */}
      {quizData && <MicroQuiz quizData={quizData} />}
    </div>
  );
};

function Abyss() {
  const { logout } = useAuth();

  const [panel, setPanel] = useState('tutor');
  const [menuOpen, setMenuOpen] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(true);
  const [videoError, setVideoError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [mediaMode, setMediaMode] = useState("youtube");
  const [videoUrl, setVideoUrl] = useState("https://www.youtube.com/watch?v=FjCgEbD2r4o");
  const [localVideoFile, setLocalVideoFile] = useState(null);

  const [messages, setMessages] = useState([{ role: "System", text: "UI is connected. Load a video, connect the tab, and ask a doubt!" }]);
  const [query, setQuery] = useState("");
  const [threadId, setThreadId] = useState(null);
  const [isSending, setIsSending] = useState(false);

  const activeChat = useRef(null);
  const liveContextRef = useRef("");
  const playerRef = useRef(null); 
  const localPlayerRef = useRef(null); 
  const chatBoxRef = useRef(null);

  useEffect(() => {
    if (!window.YT && !document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      const firstScriptTag = document.getElementsByTagName("script")[0];
      firstScriptTag.parentNode.insertBefore(tag, firstScriptTag);
    }
    return () => {
      activeChat.current?.abort();
      if (playerRef.current && typeof playerRef.current.destroy === 'function') playerRef.current.destroy();

    };
  }, []);

  useEffect(() => {
    if (chatBoxRef.current) chatBoxRef.current.scrollTop = chatBoxRef.current.scrollHeight;
  }, [messages, panel]);

  useEffect(() => () => {
    if (localVideoFile) URL.revokeObjectURL(localVideoFile);
  }, [localVideoFile]);

  const extractVideoID = (url) => {
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
    const match = url.match(regExp);
    return match && match[2].length === 11 ? match[2] : null;
  };

  const loadVideo = () => {
    if (mediaMode === "local") return; 
    const videoId = extractVideoID(videoUrl);
    if (!videoId) return setVideoError('Enter a valid YouTube video link.');
    if (!window.YT?.Player) return setVideoError('YouTube is still loading. Check your connection and retry.');
    setVideoError('');
    setLoaded(true);
    setSourceOpen(false);
    resetSession();
    if (playerRef.current && typeof playerRef.current.loadVideoById === "function") {
      playerRef.current.loadVideoById(videoId);
    } else {
      playerRef.current = new window.YT.Player("youtube-player", {
        height: "100%", width: "100%", videoId: videoId, playerVars: { autoplay: 1, playsinline: 1 },
      });
    }
  };

  const handleLocalFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const objectUrl = URL.createObjectURL(file);
    setSourceOpen(false);
    setLocalVideoFile(objectUrl);
    resetSession();
  };

  const resetSession = () => {
    activeChat.current?.abort();
    setThreadId(null);
    setMessages([{ role: "System", text: "New session started." }]);
  };

  const getCurrentTimestamp = () => {
    let totalSeconds = 0;
    if (mediaMode === "youtube" && playerRef.current && playerRef.current.getCurrentTime) {
      totalSeconds = Math.floor(playerRef.current.getCurrentTime());
    } else if (mediaMode === "local" && localPlayerRef.current) {
      totalSeconds = Math.floor(localPlayerRef.current.currentTime);
    }
    let minutes = Math.floor(totalSeconds / 60);
    let seconds = totalSeconds % 60;
    return `${minutes}:${seconds < 10 ? "0" : ""}${seconds}`;
  };

  const sendDoubt = async () => {
    if (!query.trim() || isSending) return;
    const request = new AbortController();
    activeChat.current = request;
    const currentTimestamp = getCurrentTimestamp();

    setMessages((prev) => [ ...prev, { role: "Student", text: query, time: threadId ? "Follow-up" : currentTimestamp } ]);
    setMessages((prev) => [...prev, { role: "Abyss", text: "" }]);
    setIsSending(true);

    const payload = { 
        query, 
        timestamp: currentTimestamp,
        contextText: liveContextRef.current.slice(-90000)
    };

    if (threadId) { payload.threadId = threadId; } else { payload.url = mediaMode === "youtube" ? videoUrl : "local_file"; }
    setQuery("");

    try {
      const response = await api.stream("/doubt", payload, { signal: AbortSignal.any([request.signal, AbortSignal.timeout(120000)]) });
      const id = await readChat(response, text => {
        setMessages(prev => prev.map((message, index) => index === prev.length - 1
          ? { ...message, text: message.text + text } : message));
      });
      if (!request.signal.aborted) setThreadId(id);
    } catch (error) {
      if (request.signal.aborted) return;
      const detail = error.name === 'TimeoutError' ? 'Chat request timed out.'
        : error instanceof TypeError ? 'Cannot reach the chat API. Check your connection and API URL.'
        : error.message;
      setMessages(prev => [...(prev.at(-1)?.text ? prev : prev.slice(0, -1)),
        { role: "System Error", text: '⚡ ' + detail }]);
    } finally {
      activeChat.current = null;
      setIsSending(false);
    }
  };

  return (
    <main className="workspace">
      <section className="media-column" aria-label="Video">
        <header className="workspace-header">
          <h1 className="text-2xl font-black text-red-500 tracking-tight">ABYSS.</h1>
          <button className="compact-control" aria-expanded={sourceOpen} aria-controls="source"
            onClick={() => setSourceOpen(!sourceOpen)}>Source {sourceOpen ? '−' : '+'}</button>
          <button className="compact-control" aria-expanded={menuOpen} aria-controls="account"
            onClick={() => setMenuOpen(!menuOpen)}>Menu</button>
          <nav id="account" className={menuOpen ? 'account open' : 'account'}>
            <button className="text-sm text-gray-300 hover:text-red-300 px-2" onClick={logout}>Logout</button>
          </nav>
          <form id="source" className={sourceOpen ? 'source open' : 'source'}
            onSubmit={event => { event.preventDefault(); loadVideo(); }}>
            <select aria-label="Video source" value={mediaMode} onChange={event => {
              playerRef.current?.destroy?.();
              playerRef.current = null;
              setLoaded(false);
              setVideoError('');
              setMediaMode(event.target.value);
            }}>
              <option value="youtube">YouTube URL</option>
              <option value="local">Local video</option>
            </select>
            {mediaMode === 'youtube' ? <>
              <input aria-label="YouTube link" inputMode="url" placeholder="Paste YouTube link"
                value={videoUrl} onChange={event => setVideoUrl(event.target.value)} />
              <button className="rounded-lg bg-red-600 hover:bg-red-700 px-4 font-semibold">Load</button>
            </> :
              <label className="relative flex-1 rounded-lg p-3 bg-gray-800 text-center cursor-pointer focus-within:ring-2">
                Choose MP4 or WebM
                <input type="file" accept="video/mp4,video/webm" onChange={handleLocalFileUpload}
                  className="absolute inset-0 opacity-0 w-full h-full cursor-pointer" />
              </label>}
            {videoError && <p role="alert" className="w-full text-red-300">{videoError}</p>}
          </form>
        </header>
        <div className="video-stage">
          {mediaMode === 'youtube' ? <>
            <div className="absolute inset-0"><div id="youtube-player" /></div>
            {!loaded && <p>Paste a link and select Load to start watching.</p>}
          </> : localVideoFile ?
            <video ref={localPlayerRef} src={localVideoFile} controls playsInline className="w-full h-full object-contain" /> :
            <p>Choose a local video to start watching.</p>}
        </div>
      </section>
      <div className="panel-switch" role="group" aria-label="Learning panel">
        <button aria-pressed={panel === 'tutor'} onClick={() => setPanel('tutor')}>AI Tutor</button>
        <button aria-pressed={panel === 'transcript'} onClick={() => setPanel('transcript')}>Transcript</button>
      </div>
      <section aria-label="Live transcript" className={'transcript ' + (panel === 'transcript' ? 'current' : '')}>
        <AbyssListener liveContextRef={liveContextRef} />
      </section>
      <section aria-label="Virtual Tutor" className={'tutor ' + (panel === 'tutor' ? 'current' : '')}>
        <div className="px-3 py-2 bg-gray-800 border-b border-gray-700 flex justify-between items-center shadow-md z-10">
          <h2 className="font-semibold text-lg flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></span> Virtual Tutor
          </h2>
          <button onClick={resetSession} className="text-sm bg-gray-700 hover:bg-gray-600 px-3 py-1.5 rounded transition">Clear Chat</button>
        </div>

        <div ref={chatBoxRef} className="messages min-h-0 flex-1 p-2 sm:p-4 overflow-y-auto flex flex-col gap-4">
          {messages.map((msg, idx) => (
            <div key={idx} className={`min-w-0 shrink-0 px-3 py-3 rounded-xl max-w-full sm:max-w-[94%] text-sm shadow-md ${ msg.role === "Student" ? "self-end bg-red-600 text-white rounded-tr-none" : "self-start bg-gray-800 border border-gray-700 text-gray-200 rounded-tl-none" }`}>
              <div className="font-bold text-xs mb-1">
                {msg.role} {msg.time && <span className="text-xs ml-2">@ {msg.time}</span>}
              </div>
              {msg.role === "Student" || msg.role.includes("Error") || msg.role === "System" ? (
                 <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
              ) : (
                 <MessageParser text={msg.text} />
              )}
            </div>
          ))}
        </div>

        <div className="composer p-2 sm:p-4 bg-gray-800 border-t border-gray-700">
          <div className="flex gap-2">
            <input aria-label="Ask your tutor" type="text" placeholder="Ask a doubt or request a quiz" className="min-w-0 flex-1 bg-gray-900 border border-gray-700 rounded-lg px-4 py-3 text-base focus:outline-none focus:border-red-500 transition" value={query} onChange={(e) => setQuery(e.target.value)}
              onFocus={event => {
                const field = event.currentTarget;
                if (window.matchMedia("(max-width: 63.999rem)").matches)
                  setTimeout(() => {
                    if (document.activeElement === field) field.scrollIntoView({ block: "nearest" });
                  }, 300);
              }} onKeyDown={(e) => !e.nativeEvent.isComposing && e.key === "Enter" && sendDoubt()} />
            <button onClick={sendDoubt} disabled={isSending} className="bg-gray-100 hover:bg-white text-gray-900 px-5 py-3 rounded-lg font-bold transition flex items-center disabled:opacity-50">
              {isSending ? "..." : "Send"}
            </button>
          </div>
          <div className="text-xs text-gray-300 mt-2 text-center">Timestamp is automatically captured from the active video player.</div>
        </div>
      </section>
    </main>
  );
}

export default Abyss;
