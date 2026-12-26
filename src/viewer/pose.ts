// Cómo se coloca cada pieza y desde dónde se mira.
import { Box3, Matrix4, Vector3, type Object3D, type PerspectiveCamera } from 'three';

const AXES = ['x', 'y', 'z'] as const;
const GAP = 0.07;

function boxOf(object: Object3D): Box3 {
  object.updateMatrixWorld(true);
  return new Box3().setFromObject(object);
}

/** Pone el arma de lado: lo más largo en horizontal y lo más fino hacia quien mira. */
function turnSideways(object: Object3D): void {
  const size = boxOf(object).getSize(new Vector3());
  const [thin, middle, long] = [0, 1, 2].sort((a, b) => size[AXES[a]] - size[AXES[b]]);
  const unit = (axis: number) => new Vector3(Number(axis === 0), Number(axis === 1), Number(axis === 2));
  const turn = new Matrix4().makeBasis(unit(long), unit(middle), unit(thin)).transpose();
  // Un cambio de ejes puede dejar el arma como en un espejo. En ese caso se mira por la otra cara.
  if (turn.determinant() < 0) turn.premultiply(new Matrix4().makeScale(1, 1, -1));
  object.quaternion.setFromRotationMatrix(turn);
}

/** Coloca las piezas de un arma (la espada y su escudo) una al lado de otra, o una encima de otra si así se ven más grandes. */
export function arrangeWeapon(objects: Object3D[], aspect: number): void {
  objects.forEach(turnSideways);
  const boxes = objects.map(boxOf);
  const sizes = boxes.map((box) => box.getSize(new Vector3()));
  const sum = (axis: 'x' | 'y') => sizes.reduce((total, size) => total + size[axis], 0);
  const max = (axis: 'x' | 'y') => Math.max(...sizes.map((size) => size[axis]));
  const gap = GAP * Math.max(max('x'), max('y')) * (objects.length - 1);
  const rowScale = Math.min(aspect / (sum('x') + gap), 1 / max('y'));
  const columnScale = Math.min(aspect / max('x'), 1 / (sum('y') + gap));
  const axis = rowScale >= columnScale ? 'x' : 'y';

  // En columna se empieza por arriba, y en fila por la izquierda.
  const direction = axis === 'x' ? 1 : -1;
  let at = (-direction * (sum(axis) + gap)) / 2;
  objects.forEach((object, i) => {
    const center = boxes[i].getCenter(new Vector3());
    object.position.sub(center);
    object.position[axis] += at + (direction * sizes[i][axis]) / 2;
    at += direction * (sizes[i][axis] + gap / Math.max(1, objects.length - 1));
  });
}

interface FitOptions {
  /** Aire alrededor: con 1 toca los bordes. */
  margin?: number;
  /** Parte del alto que se puede usar, de 0 a 1. */
  height?: number;
}

/** Aleja la cámara lo justo para que todo quepa, mirando desde `direction`. */
export function fitCamera(
  camera: PerspectiveCamera,
  objects: Object3D[],
  direction: Vector3,
  { margin = 1.12, height = 1 }: FitOptions = {},
): Vector3 {
  const boxes = objects.map(boxOf);
  const target = boxes.reduce((all, box) => all.union(box), new Box3()).getCenter(new Vector3());
  const toCamera = direction.clone().normalize();
  const right = new Vector3().crossVectors(camera.up, toCamera).normalize();
  const up = new Vector3().crossVectors(toCamera, right);
  const tangent = Math.tan((camera.fov * Math.PI) / 360) / margin;

  let distance = 0;
  const corner = new Vector3();
  for (const { min, max } of boxes) {
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).sub(target);
      const depth = corner.dot(toCamera);
      const wide = Math.abs(corner.dot(right)) / (tangent * camera.aspect);
      const tall = Math.abs(corner.dot(up)) / (tangent * height);
      distance = Math.max(distance, wide + depth, tall + depth);
    }
  }
  camera.position.copy(target).addScaledVector(toCamera, distance);
  camera.near = distance / 50;
  camera.far = distance * 12;
  camera.lookAt(target);
  camera.updateProjectionMatrix();
  return target;
}

/** Vista de tres cuartos: se aprecia el volumen sin perder la silueta. */
export const VIEW = {
  weapon: new Vector3(-0.32, 0.3, 1),
  armor: new Vector3(0.42, 0.12, 1),
};
