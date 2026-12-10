import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { verifySessionToken } from './security.ts';
import { db, generateId, lookupUserById } from './db.ts';
import type { UserRole } from '../shared/types.ts';

interface ConnectedClient {
  ws: WebSocket;
  userId: string;
  username: string;
  fullName: string;
  role: UserRole;
  sessionId: string;
  activeAttemptId?: string;
}

const clients = new Set<ConnectedClient>();
const disconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function broadcastToMonitors(eventType: string, payload: unknown): void {
  const message = JSON.stringify({ type: eventType, payload, timestamp: new Date().toISOString() });
  for (const client of clients) {
    if (
      (client.role === 'SUPER_ADMIN' || client.role === 'TEACHER') &&
      client.ws.readyState === WebSocket.OPEN
    ) {
      client.ws.send(message);
    }
  }
}

export function sendToStudent(studentId: string, eventType: string, payload: unknown): void {
  const message = JSON.stringify({ type: eventType, payload, timestamp: new Date().toISOString() });
  for (const client of clients) {
    if (client.userId === studentId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(message);
    }
  }
}

export function setupWebSocketServer(server: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const reqUrl = new URL(request.url || '/', 'http://localhost');
    if (reqUrl.pathname !== '/ws') {
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws);
    });
  });

  wss.on('connection', (ws: WebSocket) => {
    let clientMeta: ConnectedClient | null = null;

    const authTimeout = setTimeout(() => {
      if (!clientMeta && ws.readyState === WebSocket.OPEN) {
        ws.close(4001, 'Authentication timeout');
      }
    }, 8000);

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; token?: string; attemptId?: string };

        if (msg.type === 'auth' && msg.token) {
          const payload = verifySessionToken(msg.token);
          if (!payload) {
            ws.close(4002, 'Invalid token');
            return;
          }
          const lookup = lookupUserById(payload.userId);
          if (!lookup || lookup.user.status !== 'ACTIVE') {
            ws.close(4003, 'Unauthorized');
            return;
          }
          clearTimeout(authTimeout);
          clientMeta = {
            ws,
            userId: lookup.user.id,
            username: lookup.user.username,
            fullName: lookup.user.fullName,
            role: lookup.user.role,
            sessionId: payload.sessionId,
          };
          clients.add(clientMeta);

          // Cancel pending disconnect timer if student reconnected quickly
          const pending = disconnectTimers.get(lookup.user.id);
          if (pending) {
            clearTimeout(pending);
            disconnectTimers.delete(lookup.user.id);
          }

          ws.send(JSON.stringify({ type: 'auth:ok', role: lookup.user.role }));
          return;
        }

        if (!clientMeta) return;

        if (msg.type === 'attempt:bind' && msg.attemptId && clientMeta.role === 'STUDENT') {
          clientMeta.activeAttemptId = msg.attemptId;
          // Check if student reconnected after a recorded disconnect
          const attempt = db
            .prepare('SELECT id, exam_id, status FROM exam_attempts WHERE id = ? AND student_id = ?')
            .get(msg.attemptId, clientMeta.userId) as
            | { id: string; exam_id: string; status: string }
            | undefined;

          if (attempt && attempt.status === 'IN_PROGRESS') {
            broadcastToMonitors('student:online', {
              attemptId: attempt.id,
              examId: attempt.exam_id,
              studentId: clientMeta.userId,
              studentName: clientMeta.fullName,
            });
          }
        }

        if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong' }));
        }
      } catch {
        // Ignore malformed WS packets
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      if (!clientMeta) return;
      const closedClient = clientMeta;
      clients.delete(closedClient);

      if (closedClient.role === 'STUDENT' && closedClient.activeAttemptId) {
        const attemptId = closedClient.activeAttemptId;
        const userId = closedClient.userId;

        const timer = setTimeout(() => {
          disconnectTimers.delete(userId);
          // Check if student opened another socket in the meantime
          const stillConnected = Array.from(clients).some(
            (c) => c.userId === userId && c.ws.readyState === WebSocket.OPEN
          );
          if (stillConnected) return;

          const attempt = db
            .prepare('SELECT id, exam_id, status, disconnect_count FROM exam_attempts WHERE id = ? AND student_id = ?')
            .get(attemptId, userId) as
            | { id: string; exam_id: string; status: string; disconnect_count: number }
            | undefined;

          if (attempt && attempt.status === 'IN_PROGRESS') {
            const now = new Date().toISOString();
            db.prepare('UPDATE exam_attempts SET disconnect_count = disconnect_count + 1 WHERE id = ?').run(
              attempt.id
            );
            const eventId = generateId('proc');
            db.prepare(`
              INSERT INTO proctoring_events (id, attempt_id, exam_id, student_id, event_type, severity, details, created_at)
              VALUES (?, ?, ?, ?, 'DISCONNECTED', 'WARNING', ?, ?)
            `).run(
              eventId,
              attempt.id,
              attempt.exam_id,
              userId,
              'Mất kết nối máy chủ trong lúc đang làm bài.',
              now
            );

            broadcastToMonitors('proctoring:alert', {
              id: eventId,
              attemptId: attempt.id,
              examId: attempt.exam_id,
              studentId: userId,
              studentName: closedClient.fullName,
              eventType: 'DISCONNECTED',
              severity: 'WARNING',
              details: 'Mất kết nối máy chủ trong lúc đang làm bài.',
              createdAt: now,
            });
          }
        }, 4000);

        disconnectTimers.set(userId, timer);
      }
    });
  });
}
