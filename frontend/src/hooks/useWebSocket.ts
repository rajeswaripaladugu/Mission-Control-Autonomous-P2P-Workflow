import { useEffect, useRef, useCallback, useState } from "react";
import { WSMessage } from "../types";

const WS_BASE = import.meta.env.VITE_WS_URL || "ws://localhost:8000";

interface UseWebSocketOptions {
  workflowId: string;
  onMessage: (msg: WSMessage) => void;
  enabled?: boolean;
}

export function useWebSocket({ workflowId, onMessage, enabled = true }: UseWebSocketOptions) {
  const wsRef = useRef<WebSocket | null>(null);
  const [connected, setConnected] = useState(false);
  const [reconnectCount, setReconnectCount] = useState(0);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  const connect = useCallback(() => {
    if (!enabled) return;
    const url = workflowId === "__global__"
      ? `${WS_BASE}/ws/dashboard`
      : `${WS_BASE}/ws/${workflowId}`;

    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
      setReconnectCount(0);
    };

    ws.onmessage = (e) => {
      try {
        const msg: WSMessage = JSON.parse(e.data);
        onMessageRef.current(msg);
      } catch {
        // ignore malformed messages
      }
    };

    ws.onclose = () => {
      setConnected(false);
      // Exponential backoff reconnect
      const delay = Math.min(1000 * Math.pow(2, reconnectCount), 30000);
      reconnectTimer.current = setTimeout(() => {
        setReconnectCount((c) => c + 1);
        connect();
      }, delay);
    };

    ws.onerror = () => ws.close();
  }, [workflowId, enabled, reconnectCount]);

  useEffect(() => {
    connect();
    return () => {
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      wsRef.current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workflowId, enabled]);

  const send = useCallback((msg: object) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  const ping = useCallback(() => send({ type: "ping" }), [send]);

  return { connected, send, ping };
}
