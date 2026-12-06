import * as THREE from 'three';
// Shaders in world.js output colours directly, so keep three's colour pipeline linear-in/linear-out.
THREE.ColorManagement.enabled = false;
