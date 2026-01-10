import { ErrorData } from '../types';
import { setTimeout as setTimeoutPromise } from 'timers/promises';

export interface BatchConfig {
  batchSize: number;
  batchTimeout: number;
  maxPayloadSize?: number;
  enableHistory?: boolean;
  maxHistorySize?: number;
}

export interface BatchStats {
  currentSize: number;
  totalBatches: number;
  totalErrors: number;
  averageBatchSize: number;
  lastSentAt?: number;
  history?: BatchHistoryEntry[];
}

export interface BatchHistoryEntry {
  timestamp: number;
  size: number;
  payloadSize: number;
  success: boolean;
  error?: string;
}

/**
 * 批处理管理器类，用于批量发送错误数据
 */
export class BatchManager {
  private config: BatchConfig;
  private currentBatch: ErrorData[] = [];
  private sendFunction?: (batch: ErrorData[]) => Promise<void>;
  private batchTimeout?: NodeJS.Timeout;
  private stats: BatchStats = {
    currentSize: 0,
    totalBatches: 0,
    totalErrors: 0,
    averageBatchSize: 0,
    history: [],
  };

  /**
   * 创建批处理管理器实例
   * @param config 批处理配置
   */
  constructor(config: Partial<BatchConfig> = {}) {
    this.config = {
      batchSize: 10,
      batchTimeout: 5000, // 5 秒
      maxPayloadSize: 512000, // 500KB
      enableHistory: true,
      maxHistorySize: 100,
      ...config,
    };

    if (this.config.enableHistory) {
      this.stats.history = [];
    }
  }

  /**
   * 设置发送函数
   * @param sendFunction 用于发送批处理数据的函数
   */
  setSendFunction(sendFunction: (batch: ErrorData[]) => Promise<void>): void {
    this.sendFunction = sendFunction;
  }

  /**
   * 将错误数据添加到批处理队列
   * @param errorData 错误数据
   */
  addToBatch(errorData: ErrorData): void {
    this.currentBatch.push(errorData);
    this.stats.currentSize = this.currentBatch.length;
    this.stats.totalErrors++;

    // 检查批处理是否已准备好发送
    if (this.currentBatch.length >= this.config.batchSize) {
      this.flush();
    } else {
      // 如果尚未设置，则为当前批处理设置超时
      if (!this.batchTimeout) {
        this.batchTimeout = setTimeout(() => {
          this.flush();
        }, this.config.batchTimeout);
      }
    }
  }

  /**
   * 立即刷新并发送当前批处理
   * @returns Promise<void>
   */
  async flush(): Promise<void> {
    if (this.currentBatch.length === 0 || !this.sendFunction) {
      return;
    }

    const batchToSend = [...this.currentBatch];
    const payloadSize = this.calculateBatchSize(batchToSend);
    
    // 清空当前批处理和超时
    this.currentBatch = [];
    this.stats.currentSize = 0;
    
    if (this.batchTimeout) {
      clearTimeout(this.batchTimeout);
      this.batchTimeout = undefined;
    }

    // 检查负载大小限制
    if (this.config.maxPayloadSize && payloadSize > this.config.maxPayloadSize) {
      console.warn(`Batch payload size (${payloadSize}) exceeds limit (${this.config.maxPayloadSize}). Splitting batch.`);
      await this.sendBatchInChunks(batchToSend);
    } else {
      await this.sendBatch(batchToSend);
    }
  }

  /**
   * 发送批处理数据
   * @param batch 要发送的错误数据批次
   * @returns Promise<void>
   */
  private async sendBatch(batch: ErrorData[]): Promise<void> {
    if (!this.sendFunction) {
      throw new Error('Send function not set');
    }

    const startTime = Date.now();
    const payloadSize = this.calculateBatchSize(batch);

    try {
      await this.sendFunction(batch);
      
      // 更新统计信息
      this.stats.totalBatches++;
      this.stats.lastSentAt = Date.now();
      this.updateAverageBatchSize(batch.length);

      // 记录历史
      if (this.config.enableHistory) {
        this.addToHistory({
          timestamp: startTime,
          size: batch.length,
          payloadSize,
          success: true,
        });
      }

      console.log(`Successfully sent batch of ${batch.length} errors (${payloadSize} bytes)`);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      
      // 在历史中记录失败的批次
      if (this.config.enableHistory) {
        this.addToHistory({
          timestamp: startTime,
          size: batch.length,
          payloadSize,
          success: false,
          error: errorMessage,
        });
      }

      console.error(`Failed to send batch of ${batch.length} errors:`, errorMessage);
      throw error;
    }
  }

  /**
   * 将批处理数据分块发送
   * @param batch 要发送的错误数据批次
   * @returns Promise<void>
   */
  private async sendBatchInChunks(batch: ErrorData[]): Promise<void> {
    const chunks: ErrorData[][] = [];
    let currentChunk: ErrorData[] = [];
    let currentChunkSize = 0;

    for (const errorData of batch) {
      const errorSize = this.calculateItemSize(errorData);
      
      if (currentChunkSize + errorSize > this.config.maxPayloadSize! && currentChunk.length > 0) {
        chunks.push(currentChunk);
        currentChunk = [errorData];
        currentChunkSize = errorSize;
      } else {
        currentChunk.push(errorData);
        currentChunkSize += errorSize;
      }
    }

    if (currentChunk.length > 0) {
      chunks.push(currentChunk);
    }

    // 顺序发送块
    for (const chunk of chunks) {
      await this.sendBatch(chunk);
      
      // 块之间的小延迟，避免压垮服务器
      if (chunks.length > 1) {
        await this.sleep(100);
      }
    }
  }

  /**
   * 计算批处理大小
   * @param batch 错误数据批次
   * @returns 字节大小
   */
  private calculateBatchSize(batch: ErrorData[]): number {
    return Buffer.byteLength(JSON.stringify(batch), 'utf8');
  }

  /**
   * 计算单个错误数据项的大小
   * @param errorData 错误数据
   * @returns 字节大小
   */
  private calculateItemSize(errorData: ErrorData): number {
    return Buffer.byteLength(JSON.stringify(errorData), 'utf8');
  }

  /**
   * 更新平均批处理大小
   * @param batchSize 当前批处理大小
   */
  private updateAverageBatchSize(batchSize: number): void {
    const totalBatches = this.stats.totalBatches;
    if (totalBatches === 1) {
      this.stats.averageBatchSize = batchSize;
    } else {
      this.stats.averageBatchSize = (
        (this.stats.averageBatchSize * (totalBatches - 1) + batchSize) / totalBatches
      );
    }
  }

  /**
   * 添加历史记录
   * @param entry 历史记录条目
   */
  private addToHistory(entry: BatchHistoryEntry): void {
    if (!this.stats.history) {
      return;
    }

    this.stats.history.push(entry);

    // 维护最大历史大小
    if (this.stats.history.length > (this.config.maxHistorySize || 100)) {
      this.stats.history = this.stats.history.slice(-(this.config.maxHistorySize || 100));
    }
  }

  /**
   * 休眠指定毫秒数
   * @param ms 毫秒数
   * @returns Promise<void>
   */
  private sleep(ms: number): Promise<void> {
    return setTimeoutPromise(ms);
  }

  /**
   * 获取统计信息
   * @returns 批处理统计信息
   */
  getStats(): BatchStats {
    return {
      ...this.stats,
      history: this.config.enableHistory ? [...(this.stats.history || [])] : undefined,
    };
  }

  /**
   * 获取当前批处理数据
   * @returns 当前批处理数据的副本
   */
  getCurrentBatch(): ErrorData[] {
    return [...this.currentBatch];
  }

  /**
   * 清空当前批处理
   */
  clearCurrentBatch(): void {
    this.currentBatch = [];
    this.stats.currentSize = 0;
    
    if (this.batchTimeout) {
      clearTimeout(this.batchTimeout);
      this.batchTimeout = undefined;
    }
  }

  /**
   * 更新配置
   * @param updates 配置更新项
   */
  updateConfig(updates: Partial<BatchConfig>): void {
    this.config = { ...this.config, ...updates };
    
    // 如果历史记录被禁用，清空它
    if (!this.config.enableHistory && this.stats.history) {
      this.stats.history = [];
    }
    
    // 如果历史记录被启用，初始化它
    if (this.config.enableHistory && !this.stats.history) {
      this.stats.history = [];
    }
  }

  /**
   * 获取配置
   * @returns 当前配置的副本
   */
  getConfig(): BatchConfig {
    return { ...this.config };
  }

  /**
   * 重置统计信息
   */
  resetStats(): void {
    this.stats = {
      currentSize: this.currentBatch.length,
      totalBatches: 0,
      totalErrors: 0,
      averageBatchSize: 0,
      history: this.config.enableHistory ? [] : undefined,
    };
  }

  /**
   * 销毁批处理管理器，清理资源
   */
  destroy(): void {
    if (this.batchTimeout) {
      clearTimeout(this.batchTimeout);
      this.batchTimeout = undefined;
    }
    
    // 尝试刷新剩余项
    if (this.currentBatch.length > 0) {
      this.flush().catch(error => {
        console.error('Error flushing batch during destroy:', error);
      });
    }
  }
}