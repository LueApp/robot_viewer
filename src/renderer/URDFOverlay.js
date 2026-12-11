import { disposeModelResources } from './disposeModelResources.js';
import * as THREE from 'three';

export function isPoseJoint(joint) {
    return ['revolute', 'continuous', 'prismatic'].includes(joint?.type);
}

export function canLinkJoints(a, b) {
    return isPoseJoint(a) && isPoseJoint(b) && !a.threeObject.mimicJoint && !b.threeObject.mimicJoint
        && (a.type === 'prismatic') === (b.type === 'prismatic');
}

function frameInParent(frame, parent, target) {
    target.identity();
    for (let node = frame; node !== parent; node = node.parent) {
        if (node.matrixAutoUpdate) node.updateMatrix();
        target.premultiply(node.matrix);
    }
    return target;
}

export class URDFOverlay {
    constructor(model) {
        this.model = model;
        this.root = model.threeObject;
        this.placement = new THREE.Group();
        this.placement.matrixAutoUpdate = false;
        this.placement.add(this.root);
        this.offset = new THREE.Matrix4();
        this.referenceTransform = new THREE.Matrix4();
        this.ghost = new THREE.MeshPhongMaterial({
            color: 0x36a8c2, shininess: 28, transparent: true, opacity: 0.45,
            depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
        });
        this.originalMaterials = new Map();
        this.root.traverse(object => {
            if (!object.isMesh) return;
            this.originalMaterials.set(object, object.material);
        });
    }

    setAlignment(primaryLink, referenceLink, xyz, rpyDegrees) {
        this.primaryLink = primaryLink;
        this.referenceLink = referenceLink;
        const rotation = new THREE.Euler(...rpyDegrees.map(THREE.MathUtils.degToRad), 'ZYX');
        this.offset.makeRotationFromEuler(rotation).setPosition(...xyz);
    }

    updateAlignment(primary) {
        if (!primary) return;
        const primaryFrame = primary.links.get(this.primaryLink)?.threeObject ?? primary.threeObject;
        const referenceFrame = this.model.links.get(this.referenceLink)?.threeObject ?? this.root;
        // Both models share the viewer's up-axis parent. Solve for the placement
        // that puts the reference frame at primaryFrame * offset in that space.
        const target = frameInParent(primaryFrame, primary.threeObject.parent, this.placement.matrix);
        const reference = frameInParent(referenceFrame, this.placement, this.referenceTransform);
        target.multiply(this.offset).multiply(reference.invert());
        this.placement.matrixWorldNeedsUpdate = true;
    }

    setView(mode, opacity) {
        this.ghost.opacity = opacity;
        if (this.mode === mode) return;
        this.mode = mode;
        const solid = mode === 'wipe';
        for (const [mesh, original] of this.originalMaterials) {
            mesh.material = solid ? original : this.ghost;
            mesh.renderOrder = solid ? 0 : 1;
            mesh.castShadow = solid;
            mesh.receiveShadow = solid;
        }
    }

    setJoint(name, value) {
        const joint = this.model.joints.get(name);
        if (!isPoseJoint(joint) || joint.threeObject.mimicJoint || !Number.isFinite(value)) return;
        joint.threeObject.setJointValue(value);
        joint.currentValue = joint.threeObject.angle;
        return joint.currentValue;
    }

    syncJoint(primaryJoint) {
        const reference = this.model.joints.get(primaryJoint.name);
        if (canLinkJoints(primaryJoint, reference)) {
            this.setJoint(reference.name, primaryJoint.threeObject.angle);
        }
    }

    dispose() {
        this.placement.removeFromParent();
        for (const [mesh, original] of this.originalMaterials) mesh.material = original;
        disposeModelResources(this.root, [this.ghost]);
        this.originalMaterials.clear();
    }
}
