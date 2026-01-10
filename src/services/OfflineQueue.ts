import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { ErrorData } from '../types';

export interface QueuedError {
  id: string;
  data: ErrorData;
  timestamp: number;
  attempts: number;
}

/**
 * 离线队列类，用于在网络不可用时暂存错误数据
 */
export class OfflineQueue {
  private queueFile: string;
  private maxQueueSize: number;
  private maxRetries: number;
  private queue: QueuedError[] = [];
  private isProcessing = false;
  private onError: (error: Error, context?: Record<string, any>) => void;
  private onWarning: (message: string, context?: Record<string, any>) => void;

  /**
   * 创建离线队列实例
   * @param options 队列配置选项
   */
  constructor(
    options: {
      maxQueueSize?: number;
      maxRetries?: number;
      queueFile?: string;
      onError?: (error: Error, context?: Record<string, any>) => void;
      onWarning?: (message: string, context?: Record<string, any>) => void;
    } = {}
  ) {
    this.maxQueueSize = options.maxQueueSize || 100;
    this.maxRetries = options.maxRetries || 3;
    this.queueFile = options.queueFile || path.join(os.tmpdir(), 'error-explorer-queue.json');
    this.onError = options.onError || ((error) => console.error('ErrorExplorer:', error.message));
    this.onWarning = options.onWarning || ((message) => console.warn('ErrorExplorer:', message));

    this.loadQueue();
  }

  /**
   * 将错误数据加入队列
   * @param data 错误数据
   */
  enqueue(data: ErrorData): void {
    const queuedError: QueuedError = {
      id: this.generateId(),
      data,
      timestamp: Date.now(),
      attempts: 0,
    };

    this.queue.push(queuedError);

    // Respect max queue size
    if (this.queue.length > this.maxQueueSize) {
      this.queue.shift(); // Remove oldest item
    }

    this.saveQueue();
  }

  /**
   * 处理队列中的错误数据
   * @param sender 用于发送错误数据的函数
   * @returns Promise<void>
   */
  async processQueue(sender: (data: ErrorData) => Promise<void>): Promise<void> {
    if (this.isProcessing || this.queue.length === 0) {
      return;
    }

    this.isProcessing = true;

    try {
      const successfulIds: string[] = [];

      for (const queuedError of [...this.queue]) {
        try {
          await sender(queuedError.data);
          successfulIds.push(queuedError.id);
        } catch (error) {
          queuedError.attempts++;

          if (queuedError.attempts >= this.maxRetries) {
            // Remove after max retries
            successfulIds.push(queuedError.id);
            this.onWarning(
              `Dropping error after ${this.maxRetries} failed attempts`,
              { error, queuedError }
            );
          }
        }
      }

      // Remove successfully sent or failed items
      this.queue = this.queue.filter(item => !successfulIds.includes(item.id));
      this.saveQueue();
    } finally {
      this.isProcessing = false;
    }
  }

  /**
   * 获取队列大小
   * @returns 队列中的项目数量
   */
  getQueueSize(): number {
    return this.queue.length;
  }

  /**
   * 清空队列
   */
  clearQueue(): void {
    this.queue = [];
    this.saveQueue();
  }

  /**
   * 从文件加载队列
   */
  private loadQueue(): void {
    try {
      if (fs.existsSync(this.queueFile)) {
        const data = fs.readFileSync(this.queueFile, 'utf8');
        const parsed = JSON.parse(data);

        if (Array.isArray(parsed)) {
          this.queue = parsed;
          // Clean up old items (older than 24 hours)
          const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
          this.queue = this.queue.filter(item => item.timestamp > dayAgo);
        }
      }
    } catch (error) {
      this.onWarning('Failed to load queue file', { error });
      this.queue = [];
    }
  }

  /**
   * 保存队列到文件
   */
  private saveQueue(): void {
    try {
      const dir = path.dirname(this.queueFile);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      fs.writeFileSync(this.queueFile, JSON.stringify(this.queue, null, 2));
    } catch (error) {
      console.warn('ErrorExplorer: Failed to save queue file:', error);
    }
  }

  /**
   * 生成唯一 ID
   * @returns 唯一标识符字符串
   */
  private generateId(): string {
    return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * 添加错误数据到队列（兼容性方法）
   * @param data 错误数据
   */
  add(data: ErrorData): void {
    this.enqueue(data);
  }

  /**
   * 设置发送函数
   * @param sendFn 用于发送错误数据的函数
   */
  setSendFunction(sendFn: (data: ErrorData) => Promise<void>): void {
    // 存储发送函数用于处理队列
    this.sendFunction = sendFn;
  }

  private sendFunction?: (data: ErrorData) => Promise<void>;

  /**
   * 立即刷新队列，尝试发送所有待发送的错误数据
   * @returns Promise<void>
   */
  async flush(): Promise<void> {
    if (!this.sendFunction || this.isProcessing) {
      return;
    }

    this.isProcessing = true;
    const itemsToProcess = [...this.queue];
    
    for (const item of itemsToProcess) {
      try {
        await this.sendFunction(item.data);
        // Remove successful item from queue
        this.queue = this.queue.filter(q => q.id !== item.id);
      } catch (error) {
        item.attempts++;
        if (item.attempts >= this.maxRetries) {
          this.queue = this.queue.filter(q => q.id !== item.id);
        }
      }
    }
    
    this.saveQueue();
    this.isProcessing = false;
  }

  /**
   * 获取队列统计信息
   * @returns 包含队列大小和最旧项目时间戳的对象
   */
  getStats(): { queueSize: number; oldestItem: number | null } {
    return {
      queueSize: this.queue.length,
      oldestItem: this.queue.length > 0 ? this.queue[0].timestamp : null
    };
  }
}
