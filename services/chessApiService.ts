/**
 * Chess REST API Service (Alternative to Socket.IO)
 * 
 * Uses HTTP REST API instead of Socket.IO for more reliable connections
 * Uses fetch API (works in browser/Expo web, no Node.js dependencies)
 */

import Constants from 'expo-constants';
import { Platform } from 'react-native';

// Get backend URL
const getBackendUrl = (): string => {
  const expoExtraValue = "https://api.gingr.chat"
  if (expoExtraValue && typeof expoExtraValue === 'string' && expoExtraValue.trim() !== '') {
    let url = expoExtraValue.trim();
    // Replace port if needed
    if (url.includes(':3001')) {
      url = url.replace(':3001', ':3002'); // Engage server on port 3002
    } else if (url.includes(':8001')) {
      url = url.replace(':8001', ':3002');
    }
    return url;
  }
  
  // Default to localhost:3002 for Engage server
  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:3002';
  } else if (Platform.OS === 'ios') {
    return 'http://localhost:3002';
  } else {
    // Web
    return 'http://localhost:3002';
  }
};

class ChessApiService {
  private backendUrl: string;
  private pollingInterval: NodeJS.Timeout | null = null;

  constructor() {
    this.backendUrl = getBackendUrl();
    console.log(`[ChessApiService] Initialized with backend: ${this.backendUrl}`);
  }

  /**
   * Make HTTP request using fetch (works in browser/Expo web)
   */
  private async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    const url = `${this.backendUrl}${endpoint}`;
    const defaultHeaders = {
      'Content-Type': 'application/json',
    };

    const response = await fetch(url, {
      ...options,
      headers: {
        ...defaultHeaders,
        ...options.headers,
      },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ error: response.statusText }));
      throw new Error(errorData.error || `HTTP ${response.status}: ${response.statusText}`);
    }

    return response.json();
  }

  /**
   * Create a new chess room
   */
  async createRoom(userId: string): Promise<{
    success: boolean;
    roomId?: string;
    roomCode?: string;
    fen?: string;
    turn?: string;
    status?: string;
    error?: string;
  }> {
    try {
      console.log(`[ChessApiService] Creating chess room for user: ${userId}`);
      const response = await this.request<{
        success: boolean;
        roomId?: string;
        roomCode?: string;
        fen?: string;
        turn?: string;
        status?: string;
        error?: string;
      }>('/api/chess/create', {
        method: 'POST',
        body: JSON.stringify({ userId }),
        headers: {
          'X-User-Id': userId,
        },
      });

      if (response.success) {
        console.log(`[ChessApiService] ✅ Room created: ${response.roomId} (Code: ${response.roomCode})`);
        return response;
      } else {
        throw new Error(response.error || 'Failed to create room');
      }
    } catch (error: any) {
      console.error('[ChessApiService] ❌ Error creating room:', error.message);
      return {
        success: false,
        error: error.message || 'Failed to create room',
      };
    }
  }

  /**
   * Join an existing chess room by roomId or roomCode
   */
  async joinRoom(userId: string, roomIdOrCode: string): Promise<{
    success: boolean;
    roomId?: string;
    roomCode?: string;
    fen?: string;
    turn?: string;
    status?: string;
    whitePlayer?: string;
    blackPlayer?: string;
    error?: string;
  }> {
    try {
      // Check if it looks like a roomId (starts with "room_") or roomCode (short alphanumeric)
      const isRoomId = roomIdOrCode.startsWith('room_') || (roomIdOrCode.includes('-') && roomIdOrCode.length > 20);
      const isRoomCode = !isRoomId && roomIdOrCode.length <= 10;
      
      console.log(`[ChessApiService] Joining room with ${isRoomId ? 'ID' : isRoomCode ? 'code' : 'ID/code'}: ${roomIdOrCode.substring(0, 20)}...`);
      
      const requestBody: any = { userId };
      if (isRoomId) {
        requestBody.roomId = roomIdOrCode.trim();
        console.log(`[ChessApiService] 📤 Sending join request with roomId: ${requestBody.roomId}`);
      } else {
        requestBody.roomCode = roomIdOrCode.trim();
        console.log(`[ChessApiService] 📤 Sending join request with roomCode: ${requestBody.roomCode}`);
      }
      
      console.log(`[ChessApiService] 📤 Full request body:`, requestBody);
      
      const response = await this.request<{
        success: boolean;
        roomId?: string;
        roomCode?: string;
        fen?: string;
        turn?: string;
        status?: string;
        whitePlayer?: string;
        blackPlayer?: string;
        error?: string;
      }>('/api/chess/join', {
        method: 'POST',
        body: JSON.stringify(requestBody),
        headers: {
          'X-User-Id': userId,
        },
      });

      if (response.success) {
        console.log(`[ChessApiService] ✅ Joined room: ${response.roomId}`);
        return response;
      } else {
        throw new Error(response.error || 'Failed to join room');
      }
    } catch (error: any) {
      console.error('[ChessApiService] ❌ Error joining room:', error.message);
      return {
        success: false,
        error: error.message || 'Failed to join room',
      };
    }
  }

  /**
   * Get room status (for polling)
   */
  async getRoomStatus(roomId: string): Promise<{
    success: boolean;
    roomId?: string;
    roomCode?: string;
    fen?: string;
    turn?: string;
    status?: string;
    whitePlayer?: string;
    blackPlayer?: string;
    winner?: string;
    error?: string;
  }> {
    try {
      const response = await this.request<{
        success: boolean;
        roomId?: string;
        roomCode?: string;
        fen?: string;
        turn?: string;
        status?: string;
        whitePlayer?: string;
        blackPlayer?: string;
        winner?: string;
        error?: string;
      }>(`/api/chess/room/${roomId}`, {
        method: 'GET',
      });
      
      if (response.success) {
        return response;
      } else {
        throw new Error(response.error || 'Failed to get room status');
      }
    } catch (error: any) {
      console.error('[ChessApiService] ❌ Error getting room status:', error.message);
      return {
        success: false,
        error: error.message || 'Failed to get room status',
      };
    }
  }

  /**
   * Start polling room status
   */
  startPolling(
    roomId: string,
    onUpdate: (data: any) => void,
    interval: number = 2000
  ): void {
    this.stopPolling();
    console.log(`[ChessApiService] Starting polling for room: ${roomId}`);
    
    // Call immediately on start (not just on interval)
    const pollOnce = async () => {
      const status = await this.getRoomStatus(roomId);
      if (status.success) {
        console.log(`[ChessApiService] Poll update:`, { status: status.status, turn: status.turn, hasBlackPlayer: !!status.blackPlayer });
        onUpdate(status);
      }
    };
    
    // Poll immediately
    pollOnce();
    
    // Then poll on interval
    this.pollingInterval = setInterval(pollOnce, interval);
  }

  /**
   * Stop polling
   */
  stopPolling(): void {
    if (this.pollingInterval) {
      clearInterval(this.pollingInterval);
      this.pollingInterval = null;
      console.log('[ChessApiService] Stopped polling');
    }
  }

  /**
   * Make a chess move
   */
  async makeMove(
    roomId: string,
    userId: string,
    from: string,
    to: string,
    promotion?: string
  ): Promise<{
    success: boolean;
    fen?: string;
    turn?: string;
    status?: string;
    winner?: string;
    error?: string;
  }> {
    try {
      const response = await this.request<{
        success: boolean;
        fen?: string;
        turn?: string;
        status?: string;
        winner?: string;
        error?: string;
      }>('/api/chess/move', {
        method: 'POST',
        body: JSON.stringify({
          roomId,
          userId,
          from,
          to,
          promotion,
        }),
        headers: {
          'X-User-Id': userId,
        },
      });

      if (response.success) {
        console.log(`[ChessApiService] ✅ Move made: ${from}→${to}`);
        return response;
      } else {
        throw new Error(response.error || 'Failed to make move');
      }
    } catch (error: any) {
      console.error('[ChessApiService] ❌ Error making move:', error.message);
      return {
        success: false,
        error: error.message || 'Failed to make move',
      };
    }
  }
}

// Export singleton instance
const chessApiService = new ChessApiService();
export default chessApiService;

