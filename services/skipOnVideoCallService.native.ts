/**
 * SkipOn Video Call Service - Native (iOS/Android)
 * Handles WebRTC video calling via Socket.IO signaling with mobile-specific features:
 * - Network change detection
 * - Background state handling
 * - Permissions management
 */

import { io, Socket } from 'socket.io-client';
import { Platform, AppState, AppStateStatus } from 'react-native';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import {
  RTCPeerConnection,
  RTCSessionDescription,
  RTCIceCandidate,
  MediaStream,
  mediaDevices,
} from 'react-native-webrtc';

const BACKEND_URL = "https://api.gingr.chat"

export interface VideoCallCallbacks {
  onIncomingCall?: (callerId: string, roomId: string) => void;
  onCallAccepted?: (roomId: string) => void;
  onCallRejected?: (roomId: string) => void;
  onCallEnded?: (roomId: string) => void;
  onRemoteStream?: (stream: MediaStream) => void;
  onError?: (error: string) => void;
  onNetworkChange?: (isConnected: boolean) => void;
}

class SkipOnVideoCallService {
  private socket: Socket | null = null;
  private currentRoomId: string | null = null;
  private currentUserId: string | null = null;
  private callbacks: VideoCallCallbacks = {};
  private localStream: MediaStream | null = null;
  private peerConnection: RTCPeerConnection | null = null;
  private isCaller: boolean = false;
  private appStateSubscription: any = null;
  private networkSubscription: any = null;
  private isInBackground: boolean = false;
  private reconnectTimeout: NodeJS.Timeout | null = null;

  /**
   * Initialize Socket.IO connection for video calling
   */
  connect(userId: string, token?: string): void {
    if (this.socket?.connected) {
      console.log('[VideoCall] Socket already connected');
      return;
    }

    this.currentUserId = userId;

    console.log('[VideoCall] Connecting to Socket.IO:', BACKEND_URL);
    this.socket = io(BACKEND_URL, {
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      reconnectionAttempts: 10,
    });

    this.socket.on('connect', () => {
      console.log('[VideoCall] ✅ Socket connected');
      if (token) {
        this.socket?.emit('authenticate', { token });
      }
    });

    this.socket.on('disconnect', () => {
      console.log('[VideoCall] Socket disconnected');
    });

    this.setupEventHandlers();
    this.setupNetworkMonitoring();
    this.setupBackgroundMonitoring();
  }

  /**
   * Setup network change monitoring
   */
  private setupNetworkMonitoring(): void {
    this.networkSubscription = NetInfo.addEventListener((state: NetInfoState) => {
      const isConnected = state.isConnected && state.isInternetReachable;
      console.log('[VideoCall] Network state changed:', {
        isConnected,
        type: state.type,
        isInternetReachable: state.isInternetReachable,
      });

      if (this.callbacks.onNetworkChange) {
        this.callbacks.onNetworkChange(isConnected || false);
      }

      if (!isConnected && this.peerConnection) {
        console.warn('[VideoCall] ⚠️ Network disconnected during call');
        // Don't close connection immediately - wait for reconnection
        if (this.reconnectTimeout) {
          clearTimeout(this.reconnectTimeout);
        }
        this.reconnectTimeout = setTimeout(() => {
          if (!NetInfo.fetch().then((s) => s.isConnected)) {
            console.error('[VideoCall] ❌ Network still disconnected, ending call');
            if (this.callbacks.onError) {
              this.callbacks.onError('Network connection lost. Please check your internet connection.');
            }
          }
        }, 10000); // Wait 10 seconds before giving up
      } else if (isConnected && this.reconnectTimeout) {
        clearTimeout(this.reconnectTimeout);
        this.reconnectTimeout = null;
        console.log('[VideoCall] ✅ Network reconnected');
      }
    });
  }

  /**
   * Setup background state monitoring
   */
  private setupBackgroundMonitoring(): void {
    this.appStateSubscription = AppState.addEventListener('change', (nextAppState: AppStateStatus) => {
      const isBackground = nextAppState === 'background' || nextAppState === 'inactive';
      const wasInBackground = this.isInBackground;
      this.isInBackground = isBackground;

      console.log('[VideoCall] App state changed:', {
        from: wasInBackground ? 'background' : 'foreground',
        to: isBackground ? 'background' : 'foreground',
      });

      if (isBackground && !wasInBackground) {
        // App went to background
        console.log('[VideoCall] ⚠️ App moved to background');
        // Keep connection alive but reduce activity
        if (this.peerConnection) {
          // Pause video tracks to save battery
          if (this.localStream) {
            this.localStream.getVideoTracks().forEach(track => {
              track.enabled = false;
            });
          }
        }
      } else if (!isBackground && wasInBackground) {
        // App came to foreground
        console.log('[VideoCall] ✅ App moved to foreground');
        // Resume video tracks
        if (this.localStream) {
          this.localStream.getVideoTracks().forEach(track => {
            track.enabled = true;
          });
        }
        // Reconnect socket if needed
        if (this.socket && !this.socket.connected) {
          console.log('[VideoCall] Reconnecting socket after foreground');
          this.socket.connect();
        }
      }
    });
  }

  /**
   * Setup Socket.IO event handlers
   */
  private setupEventHandlers(): void {
    if (!this.socket) return;

    // Incoming call
    this.socket.on('video_call_incoming', (data: any) => {
      console.log('[VideoCall] 📞 Incoming call:', data);
      if (this.callbacks.onIncomingCall) {
        this.callbacks.onIncomingCall(data.callerId, data.roomId);
      }
    });

    // Call accepted
    this.socket.on('video_call_accepted', (data: any) => {
      console.log('[VideoCall] ✅ Call accepted:', data);
      if (this.callbacks.onCallAccepted) {
        this.callbacks.onCallAccepted(data.roomId);
      }
    });

    // Call rejected
    this.socket.on('video_call_rejected', (data: any) => {
      console.log('[VideoCall] ❌ Call rejected:', data);
      if (this.callbacks.onCallRejected) {
        this.callbacks.onCallRejected(data.roomId);
      }
    });

    // Call ended
    this.socket.on('video_call_ended', (data: any) => {
      console.log('[VideoCall] 📴 Call ended:', data);
      this.cleanup();
      if (this.callbacks.onCallEnded) {
        this.callbacks.onCallEnded(data.roomId);
      }
    });

    // WebRTC offer
    this.socket.on('video_call_offer', async (data: any) => {
      console.log('[VideoCall] 📥 Received offer');
      await this.handleOffer(data.offer, data.roomId);
    });

    // WebRTC answer
    this.socket.on('video_call_answer', async (data: any) => {
      console.log('[VideoCall] 📥 Received answer');
      await this.handleAnswer(data.answer);
    });

    // ICE candidate
    this.socket.on('video_call_ice_candidate', async (data: any) => {
      console.log('[VideoCall] 📥 Received ICE candidate');
      await this.handleIceCandidate(data.candidate);
    });

    // Error
    this.socket.on('video_call_error', (data: any) => {
      console.error('[VideoCall] ❌ Error:', data.message);
      if (this.callbacks.onError) {
        this.callbacks.onError(data.message);
      }
    });
  }

  /**
   * Set callbacks
   */
  setCallbacks(callbacks: VideoCallCallbacks): void {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  /**
   * Request camera and microphone permissions
   */
  private async requestPermissions(): Promise<boolean> {
    try {
      // For React Native WebRTC, permissions are requested automatically
      // when calling getUserMedia, but we can check availability first
      const devices = await mediaDevices.enumerateDevices();
      const hasVideo = devices.some(device => device.kind === 'videoinput');
      const hasAudio = devices.some(device => device.kind === 'audioinput');
      
      if (!hasVideo) {
        throw new Error('No camera device found');
      }
      if (!hasAudio) {
        throw new Error('No microphone device found');
      }
      
      return true;
    } catch (error: any) {
      console.error('[VideoCall] Permission check failed:', error);
      throw new Error(`Permission error: ${error.message || 'Unknown error'}`);
    }
  }

  /**
   * Initiate a video call
   */
  async initiateCall(roomId: string, callerId: string, calleeId: string): Promise<void> {
    if (!this.socket?.connected) {
      throw new Error('Socket not connected');
    }

    this.currentRoomId = roomId;
    this.isCaller = true;

    // Join video call room
    this.socket.emit('skipon_video_call_join_room', { roomId });

    // Reset any existing peer connection
    if (this.peerConnection) {
      console.log('[VideoCall] 🔄 Closing existing peer connection before creating new one');
      this.peerConnection.close();
      this.peerConnection = null;
    }

    // Request permissions
    await this.requestPermissions();

    // Get local media stream
    try {
      console.log('[VideoCall] 📹 Requesting local media stream...');
      this.localStream = await mediaDevices.getUserMedia({
        video: {
          facingMode: 'user', // Front camera
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      console.log('[VideoCall] ✅ Local stream obtained');
    } catch (error: any) {
      console.error('[VideoCall] ❌ Failed to get local stream:', error);
      
      // Handle different error types
      if (error.name === 'NotAllowedError' || error.message?.includes('permission')) {
        throw new Error('Camera/Microphone permission denied. Please allow camera and microphone access in your device settings.');
      } else if (error.name === 'NotFoundError' || error.message?.includes('No camera')) {
        throw new Error('No camera/microphone found. Please connect a camera device.');
      } else if (error.name === 'NotReadableError' || error.message?.includes('in use')) {
        throw new Error('Camera is already in use by another application.');
      } else {
        throw new Error(`Failed to access camera/microphone: ${error.message || 'Unknown error'}`);
      }
    }

    // Create peer connection
    this.createPeerConnection();

    // Add local stream to peer connection
    if (this.localStream && this.peerConnection) {
      this.localStream.getTracks().forEach(track => {
        this.peerConnection?.addTrack(track, this.localStream!);
      });
    }

    // Initiate call
    this.socket.emit('skipon_video_call_initiate', {
      roomId,
      callerId,
      calleeId,
    });

    // Create and send offer
    if (this.peerConnection) {
      try {
        // Wait a moment for ICE candidates to start gathering
        await new Promise(resolve => setTimeout(resolve, 500));
        
        const offer = await this.peerConnection.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: true,
        });
        await this.peerConnection.setLocalDescription(offer);
        
        console.log('[VideoCall] 📤 Sending offer, local description set:', offer.type);
        
        this.socket.emit('skipon_video_call_offer', {
          roomId,
          offer,
          senderId: callerId,
        });
      } catch (error: any) {
        console.error('[VideoCall] ❌ Error creating/sending offer:', error);
        if (this.callbacks.onError) {
          this.callbacks.onError(`Failed to create call: ${error.message || 'Unknown error'}`);
        }
      }
    }
  }

  /**
   * Answer an incoming call
   */
  async answerCall(roomId: string, answererId: string, accepted: boolean): Promise<void> {
    if (!this.socket?.connected) {
      throw new Error('Socket not connected');
    }

    this.socket.emit('skipon_video_call_answer', {
      roomId,
      answererId,
      accepted,
    });

    if (accepted) {
      this.currentRoomId = roomId;
      this.isCaller = false;

      // Request permissions
      await this.requestPermissions();

      // Get local media stream
      try {
        console.log('[VideoCall] 📹 Requesting local media stream...');
        this.localStream = await mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        console.log('[VideoCall] ✅ Local stream obtained');
      } catch (error: any) {
        console.error('[VideoCall] ❌ Failed to get local stream:', error);
        
        if (error.name === 'NotAllowedError' || error.message?.includes('permission')) {
          throw new Error('Camera/Microphone permission denied. Please allow camera and microphone access in your device settings.');
        } else if (error.name === 'NotFoundError' || error.message?.includes('No camera')) {
          throw new Error('No camera/microphone found. Please connect a camera device.');
        } else if (error.name === 'NotReadableError' || error.message?.includes('in use')) {
          throw new Error('Camera is already in use by another application.');
        } else {
          throw new Error(`Failed to access camera/microphone: ${error.message || 'Unknown error'}`);
        }
      }

      // Check if peer connection already exists (created by handleOffer)
      if (!this.peerConnection) {
        console.log('[VideoCall] No existing peer connection, creating new one');
        this.createPeerConnection();
      } else {
        console.log('[VideoCall] ✅ Reusing existing peer connection (from handleOffer)');
      }

      // Add local stream to peer connection
      if (this.localStream && this.peerConnection) {
        const existingSenders = this.peerConnection.getSenders();
        const hasLocalTracks = existingSenders.some(sender => {
          const track = sender.track;
          return track && this.localStream?.getTracks().includes(track);
        });

        if (!hasLocalTracks) {
          console.log('[VideoCall] ➕ Adding local tracks to existing peer connection');
          this.localStream.getTracks().forEach(track => {
            this.peerConnection?.addTrack(track, this.localStream!);
            console.log('[VideoCall] 🎤 Added track:', track.kind, track.enabled);
          });
        } else {
          console.log('[VideoCall] ✅ Local tracks already added to peer connection');
        }
      }

      // Join room (if not already joined)
      this.socket.emit('skipon_video_call_join_room', { roomId });
    }
  }

  /**
   * End the current call
   */
  endCall(roomId: string, userId: string): void {
    if (this.socket?.connected) {
      this.socket.emit('skipon_video_call_end', { roomId, userId });
    }
    this.cleanup();
  }

  /**
   * Create WebRTC peer connection
   */
  private createPeerConnection(): void {
    // Close existing peer connection if any
    if (this.peerConnection) {
      console.warn('[VideoCall] ⚠️ Creating new peer connection while one already exists. Closing old one.');
      try {
        this.peerConnection.close();
      } catch (e) {
        console.warn('[VideoCall] Error closing existing peer connection:', e);
      }
      this.peerConnection = null;
    }

    const configuration: RTCConfiguration = {
      iceServers: [
        // Google STUN servers (for NAT traversal)
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' },
        { urls: 'stun:stun3.l.google.com:19302' },
        { urls: 'stun:stun4.l.google.com:19302' },
        // Additional public STUN servers
        { urls: 'stun:stun.stunprotocol.org:3478' },
        { urls: 'stun:stun.voiparound.com' },
        { urls: 'stun:stun.voipbuster.com' },
      ],
      iceCandidatePoolSize: 10,
    };

    console.log('[VideoCall] 🔄 Creating new peer connection');
    this.peerConnection = new RTCPeerConnection(configuration);

    // Handle remote stream
    this.peerConnection.ontrack = (event) => {
      console.log('[VideoCall] 🎥 REMOTE TRACK RECEIVED!', event.track?.kind);
      
      let remoteStream: MediaStream | null = null;
      
      if (event.streams && event.streams.length > 0) {
        remoteStream = event.streams[0];
        console.log('[VideoCall] ✅ Using stream from event.streams[0]');
      } else if (event.track) {
        remoteStream = new MediaStream();
        remoteStream.addTrack(event.track);
        console.log('[VideoCall] ✅ Created new stream and added track');
      }
      
      if (remoteStream) {
        console.log('[VideoCall] 📹 Remote stream ready:', {
          streamId: remoteStream.id,
          tracks: remoteStream.getTracks().map(t => ({ kind: t.kind, enabled: t.enabled, id: t.id }))
        });
        
        if (this.callbacks.onRemoteStream) {
          this.callbacks.onRemoteStream(remoteStream);
          console.log('[VideoCall] ✅ Remote stream callback triggered');
        }
      } else {
        console.error('[VideoCall] ❌ No remote stream could be created');
      }
    };

    // Handle ICE candidates
    this.peerConnection.onicecandidate = (event) => {
      if (event.candidate) {
        console.log('[VideoCall] 🧊 ICE candidate found');
        
        if (this.socket?.connected && this.currentRoomId && this.peerConnection) {
          this.socket.emit('skipon_video_call_ice_candidate', {
            roomId: this.currentRoomId,
            candidate: event.candidate,
            senderId: this.currentUserId,
          });
        }
      } else {
        console.log('[VideoCall] 🧊 ICE candidate gathering complete');
      }
    };

    // Handle connection state changes
    this.peerConnection.onconnectionstatechange = () => {
      const state = this.peerConnection?.connectionState;
      const signalingState = this.peerConnection?.signalingState;
      const iceState = this.peerConnection?.iceConnectionState;
      
      console.log('[VideoCall] Connection state changed:', {
        connectionState: state,
        signalingState: signalingState,
        iceConnectionState: iceState,
      });
      
      if (state === 'connected') {
        console.log('[VideoCall] ✅ Peer connection established!');
      } else if (state === 'failed') {
        console.error('[VideoCall] ❌ Peer connection failed');
        setTimeout(() => {
          if (this.peerConnection?.connectionState === 'failed' && 
              this.peerConnection?.iceConnectionState === 'failed') {
            if (this.callbacks.onError) {
              this.callbacks.onError('Connection failed. Please check your network connection and try again.');
            }
          }
        }, 2000);
      }
    };
    
    // Handle ICE connection state
    this.peerConnection.oniceconnectionstatechange = () => {
      const iceState = this.peerConnection?.iceConnectionState;
      console.log('[VideoCall] ICE connection state:', iceState);
      
      if (iceState === 'failed') {
        console.error('[VideoCall] ❌ ICE connection failed');
        if (this.isCaller && this.peerConnection && 
            this.peerConnection.signalingState !== 'closed' &&
            this.peerConnection.localDescription) {
          console.log('[VideoCall] 🔄 Attempting ICE restart (caller)...');
          this.peerConnection.createOffer({ iceRestart: true })
            .then(offer => {
              return this.peerConnection?.setLocalDescription(offer);
            })
            .then(() => {
              if (this.socket?.connected && this.currentRoomId && this.currentUserId) {
                console.log('[VideoCall] 📤 Sending ICE restart offer');
                this.socket.emit('skipon_video_call_offer', {
                  roomId: this.currentRoomId,
                  offer: this.peerConnection?.localDescription,
                  senderId: this.currentUserId,
                });
              }
            })
            .catch(error => {
              console.error('[VideoCall] ❌ Error during ICE restart:', error);
            });
        }
      }
    };
  }

  /**
   * Handle WebRTC offer
   */
  private async handleOffer(offer: RTCSessionDescriptionInit, roomId: string): Promise<void> {
    if (this.peerConnection) {
      console.log('[VideoCall] 🔄 Closing existing peer connection before handling new offer');
      this.peerConnection.close();
      this.peerConnection = null;
    }

    this.createPeerConnection();

    // Add local stream to peer connection
    if (this.localStream && this.peerConnection) {
      console.log('[VideoCall] ➕ Adding local tracks to peer connection (callee)');
      this.localStream.getTracks().forEach(track => {
        this.peerConnection?.addTrack(track, this.localStream!);
      });
    }

    // Handle the offer
    if (this.peerConnection) {
      console.log('[VideoCall] 📥 Setting remote description (offer)');
      
      try {
        await this.peerConnection.setRemoteDescription(new RTCSessionDescription(offer));
        console.log('[VideoCall] ✅ Remote description (offer) set successfully');
        
        // Create and send answer
        const answer = await this.peerConnection.createAnswer();
        await this.peerConnection.setLocalDescription(answer);
        
        console.log('[VideoCall] 📤 Sending answer');
        if (this.socket?.connected) {
          this.socket.emit('skipon_video_call_answer_webrtc', {
            roomId,
            answer,
            senderId: this.currentUserId,
          });
        }
        
        this.processBufferedIceCandidates();
      } catch (error) {
        console.error('[VideoCall] ❌ Error handling offer:', error);
      }
    }
  }

  /**
   * Handle WebRTC answer
   */
  private async handleAnswer(answer: RTCSessionDescriptionInit): Promise<void> {
    if (!this.peerConnection) {
      console.error('[VideoCall] ❌ Cannot set remote description: peer connection is null');
      return;
    }

    console.log('[VideoCall] 📥 Setting remote description (answer)');
    
    try {
      await this.peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
      console.log('[VideoCall] ✅ Remote description (answer) set successfully');
      
      this.processBufferedIceCandidates();
    } catch (error: any) {
      console.error('[VideoCall] ❌ Error setting remote description (answer):', error);
      if (this.callbacks.onError) {
        this.callbacks.onError(`Failed to set remote description: ${error?.message || 'Unknown error'}`);
      }
    }
  }

  /**
   * Handle ICE candidate
   */
  private async handleIceCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    if (this.peerConnection) {
      console.log('[VideoCall] 📥 Adding ICE candidate');
      
      try {
        if (this.peerConnection.remoteDescription) {
          await this.peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
          console.log('[VideoCall] ✅ ICE candidate added successfully');
        } else {
          console.warn('[VideoCall] ⚠️ ICE candidate received but remote description not set yet, buffering...');
          this.bufferIceCandidate(candidate);
        }
      } catch (error) {
        console.error('[VideoCall] ❌ Error adding ICE candidate:', error);
      }
    }
  }

  /**
   * Buffer ICE candidates when remote description is not set
   */
  private iceCandidateBuffer: RTCIceCandidateInit[] = [];

  private bufferIceCandidate(candidate: RTCIceCandidateInit): void {
    this.iceCandidateBuffer.push(candidate);
    console.log('[VideoCall] 📦 Buffered ICE candidate, total:', this.iceCandidateBuffer.length);
  }

  /**
   * Process buffered ICE candidates
   */
  private async processBufferedIceCandidates(): Promise<void> {
    if (this.iceCandidateBuffer.length > 0 && this.peerConnection?.remoteDescription) {
      console.log('[VideoCall] 📤 Processing buffered ICE candidates:', this.iceCandidateBuffer.length);
      
      const candidates = [...this.iceCandidateBuffer];
      this.iceCandidateBuffer = [];
      
      for (const candidate of candidates) {
        try {
          if (this.peerConnection?.remoteDescription) {
            await this.peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
            console.log('[VideoCall] ✅ Buffered ICE candidate added');
          }
        } catch (error) {
          console.error('[VideoCall] ❌ Error adding buffered ICE candidate:', error);
        }
      }
    }
  }

  /**
   * Get local stream
   */
  getLocalStream(): MediaStream | null {
    return this.localStream;
  }

  /**
   * Toggle video (mute/unmute)
   */
  toggleVideo(enabled: boolean): void {
    if (this.localStream) {
      this.localStream.getVideoTracks().forEach(track => {
        track.enabled = enabled;
      });
    }
  }

  /**
   * Toggle audio (mute/unmute)
   */
  toggleAudio(enabled: boolean): void {
    if (this.localStream) {
      const audioTracks = this.localStream.getAudioTracks();
      console.log('[VideoCall] 🎤 Toggling audio:', enabled ? 'enabled' : 'disabled', 'Tracks found:', audioTracks.length);
      
      if (audioTracks.length === 0) {
        console.warn('[VideoCall] ⚠️ No audio tracks found in local stream');
        return;
      }
      
      audioTracks.forEach(track => {
        track.enabled = enabled;
        console.log('[VideoCall] 🎤 Audio track', track.id, 'enabled:', track.enabled);
        
        if (this.peerConnection) {
          const senders = this.peerConnection.getSenders();
          senders.forEach(sender => {
            if (sender.track && sender.track.kind === 'audio') {
              sender.track.enabled = enabled;
              console.log('[VideoCall] 🎤 Updated sender track', sender.track.id, 'enabled:', sender.track.enabled);
            }
          });
        }
      });
    } else {
      console.warn('[VideoCall] ⚠️ Cannot toggle audio: no local stream');
    }
  }

  /**
   * Cleanup resources
   */
  private cleanup(): void {
    // Stop local stream
    if (this.localStream) {
      this.localStream.getTracks().forEach(track => track.stop());
      this.localStream = null;
    }

    // Close peer connection
    if (this.peerConnection) {
      this.peerConnection.close();
      this.peerConnection = null;
    }

    // Leave room
    if (this.socket?.connected && this.currentRoomId) {
      this.socket.emit('skipon_video_call_leave_room', { roomId: this.currentRoomId });
    }

    this.currentRoomId = null;
    this.isCaller = false;

    // Clear reconnect timeout
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
  }

  /**
   * Disconnect
   */
  disconnect(): void {
    this.cleanup();
    
    // Remove network and background listeners
    if (this.networkSubscription) {
      this.networkSubscription();
      this.networkSubscription = null;
    }
    
    if (this.appStateSubscription) {
      this.appStateSubscription.remove();
      this.appStateSubscription = null;
    }
    
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
  }
}

export default new SkipOnVideoCallService();
