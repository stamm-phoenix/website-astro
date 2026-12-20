/** Dragging a block of the Zeitplan with the mouse; the arrow buttons do the same by keyboard and touch. */
export class BlockDrag {
  dragged = $state<{ tagIndex: number; index: number; id: string } | null>(null);
  /** Where the dragged block would land: before block `index` of the day, or at its end. */
  dropAt = $state<{ tagIndex: number; index: number } | null>(null);

  /** `drop` moves the dragged block to the place it was dropped on. */
  constructor(
    private readonly drop: (
      from: { tagIndex: number; index: number },
      to: { tagIndex: number; index: number }
    ) => void
  ) {}

  onDragStart = (event: DragEvent, tagIndex: number, index: number, id: string): void => {
    this.dragged = { tagIndex, index, id };
    event.dataTransfer?.setData('text/plain', id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    const row = (event.currentTarget as HTMLElement).closest('li');
    if (row && event.dataTransfer) event.dataTransfer.setDragImage(row, 16, 16);
  };

  onDragOver = (event: DragEvent, tagIndex: number, index: number): void => {
    if (!this.dragged) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const row = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const lower = event.clientY > row.top + row.height / 2;
    this.dropAt = { tagIndex, index: index + (lower ? 1 : 0) };
  };

  onDrop = (event: DragEvent): void => {
    event.preventDefault();
    if (this.dragged && this.dropAt) this.drop(this.dragged, this.dropAt);
    this.endDrag();
  };

  endDrag = (): void => {
    this.dragged = null;
    this.dropAt = null;
  };
}
