# Mobile WebRTC Implementation

This document describes the mobile-ready WebRTC implementation for iOS and Android platforms.

## Overview

The WebRTC video calling functionality has been converted from desktop-only to support both web and mobile platforms (iOS/Android). The implementation maintains all existing signaling, peer connections, and media streams while adding mobile-specific features.

## Key Features

### Mobile-Specific Enhancements

1. **Network Change Detection**
   - Monitors network connectivity using `@react-native-community/netinfo`
   - Automatically handles network disconnections and reconnections
   - Provides callbacks for network state changes

2. **Background State Handling**
   - Detects when app moves to background/foreground
   - Automatically pauses video tracks when in background to save battery
   - Resumes video tracks when app returns to foreground
   - Maintains socket connection during background transitions

3. **Permissions Management**
   - Handles camera and microphone permissions
   - Provides clear error messages for permission denials
   - Checks device availability before requesting media

4. **Native Video Rendering**
   - Uses `RTCView` from `react-native-webrtc` for native video rendering
   - Supports mirror mode for local video (front camera)
   - Proper video scaling and aspect ratio handling

## Architecture

### Platform-Specific Services

The implementation uses platform-specific service files:

- **`services/skipOnVideoCallService.ts`** - Main entry point (platform-aware)
- **`services/skipOnVideoCallService.web.ts`** - Web browser implementation
- **`services/skipOnVideoCallService.native.ts`** - iOS/Android implementation

The main service file automatically selects the appropriate implementation based on the platform.

### Components

- **`components/VideoCallView.tsx`** - Updated to support both web (`<video>`) and native (`RTCView`) rendering

## Dependencies

### New Dependencies Added

```json
{
  "react-native-webrtc": "^124.0.0",
  "@react-native-community/netinfo": "^11.3.1"
}
```

### Installation

```bash
npm install react-native-webrtc @react-native-community/netinfo
# or
yarn add react-native-webrtc @react-native-community/netinfo
```

**Note:** For Expo projects, you'll need to use `expo-dev-client` (which is already configured) as `react-native-webrtc` requires native code.

## Permissions

### iOS (`app.json`)

Already configured:
```json
{
  "infoPlist": {
    "NSMicrophoneUsageDescription": "This app needs access to your microphone for video calls and Sing Along feature.",
    "NSCameraUsageDescription": "This app needs access to your camera for video calls and video features."
  }
}
```

### Android (`app.json`)

Already configured:
```json
{
  "permissions": [
    "android.permission.INTERNET",
    "android.permission.ACCESS_NETWORK_STATE",
    "android.permission.RECORD_AUDIO",
    "android.permission.CAMERA",
    "android.permission.MODIFY_AUDIO_SETTINGS"
  ]
}
```

## Usage

The API remains the same as the web implementation. No changes are needed in existing code:

```typescript
import skipOnVideoCallService from '../../services/skipOnVideoCallService';

// Connect
skipOnVideoCallService.connect(userId, token);

// Set callbacks (optional: onNetworkChange for mobile)
skipOnVideoCallService.setCallbacks({
  onIncomingCall: (callerId, roomId) => { /* ... */ },
  onCallAccepted: (roomId) => { /* ... */ },
  onRemoteStream: (stream) => { /* ... */ },
  onError: (error) => { /* ... */ },
  onNetworkChange: (isConnected) => { /* ... */ }, // Mobile only
});

// Initiate call
await skipOnVideoCallService.initiateCall(roomId, callerId, calleeId);

// Answer call
await skipOnVideoCallService.answerCall(roomId, answererId, true);

// Get local stream
const localStream = skipOnVideoCallService.getLocalStream();

// Toggle video/audio
skipOnVideoCallService.toggleVideo(true);
skipOnVideoCallService.toggleAudio(true);

// End call
skipOnVideoCallService.endCall(roomId, userId);

// Disconnect
skipOnVideoCallService.disconnect();
```

## Mobile-Specific Features

### Network Change Callback

On mobile platforms, you can listen for network changes:

```typescript
skipOnVideoCallService.setCallbacks({
  onNetworkChange: (isConnected: boolean) => {
    if (!isConnected) {
      // Handle network disconnection
      console.log('Network disconnected');
    } else {
      // Handle network reconnection
      console.log('Network reconnected');
    }
  },
});
```

### Background Handling

The service automatically handles background/foreground transitions:
- Video tracks are paused when app goes to background (saves battery)
- Video tracks are resumed when app returns to foreground
- Socket connection is maintained and reconnected if needed

## Implementation Details

### WebRTC Configuration

Both web and native implementations use the same STUN servers:
- Google STUN servers (multiple for redundancy)
- Additional public STUN servers
- ICE candidate pool size: 10 (for better connection reliability)

### Media Constraints

Native implementation uses optimized constraints:
- Video: Front camera, 1280x720 ideal resolution
- Audio: Echo cancellation, noise suppression, auto gain control enabled

### Error Handling

Comprehensive error handling for:
- Permission denials
- Device not found
- Device in use
- Network failures
- Connection failures

## Testing

### iOS Testing

1. Build with `expo run:ios` or Xcode
2. Grant camera and microphone permissions when prompted
3. Test on device (simulator has limited camera support)

### Android Testing

1. Build with `expo run:android` or Android Studio
2. Grant camera and microphone permissions when prompted
3. Test on device (emulator has limited camera support)

### Network Testing

Test network change scenarios:
- Turn off WiFi during a call
- Switch between WiFi and cellular
- Enable airplane mode briefly

### Background Testing

Test background handling:
- Start a call
- Press home button (app goes to background)
- Return to app (app comes to foreground)
- Verify video resumes automatically

## Troubleshooting

### Camera/Microphone Not Working

1. Check permissions in device settings
2. Ensure no other app is using the camera
3. Restart the app after granting permissions

### Connection Failures

1. Check network connectivity
2. Verify STUN servers are accessible
3. Check firewall/NAT configuration
4. Consider adding TURN servers for symmetric NATs

### Video Not Displaying

1. Verify `RTCView` is properly imported
2. Check that stream is not null
3. Verify stream has active tracks
4. Check console logs for errors

## Future Enhancements

Potential improvements:
- TURN server support for better NAT traversal
- Adaptive bitrate based on network conditions
- Screen sharing support
- Multiple camera switching
- Audio routing (speaker/earpiece) control

## Notes

- The implementation maintains backward compatibility with existing web code
- All existing features (signaling, peer connections, media streams) are preserved
- Mobile-specific features are additive and don't affect web functionality
- The service automatically selects the correct implementation based on platform
