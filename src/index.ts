import { ErrorReporter } from './services/ErrorReporter';
import { BreadcrumbManager } from './services/BreadcrumbManager';
import { CircuitBreaker } from './services/CircuitBreaker';
import { OfflineQueue } from './services/OfflineQueue';
import { RateLimiter } from './services/RateLimiter';
import { QuotaManager } from './services/QuotaManager';
import { RetryManager } from './services/RetryManager';
import { SDKMonitor } from './services/SDKMonitor';
import { SecurityValidator } from './services/SecurityValidator';
import { BatchManager } from './services/BatchManager';
import { CompressionService } from './services/CompressionService';
import { ErrorExplorerConfig, ErrorData, UserContext, Breadcrumb, ExpressOptions } from './types';
import {
  createExpressErrorHandler,
  createExpressRequestLogger,
  setupExpressIntegration,
} from './middleware/express';

let _globalErrorReporter: ErrorReporter | null = null; // eslint-disable-line @typescript-eslint/no-unused-vars

/**
 * ErrorExplorer 主类，提供错误报告的单例接口
 */
export class ErrorExplorer {
  private static instance: ErrorReporter | null = null;

  /**
   * 初始化 ErrorExplorer 实例
   * @param config 错误报告配置
   * @returns ErrorReporter 实例
   */
  static init(config: ErrorExplorerConfig): ErrorReporter {
    ErrorExplorer.instance = new ErrorReporter(config);
    _globalErrorReporter = ErrorExplorer.instance;
    return ErrorExplorer.instance;
  }

  /**
   * 配置 ErrorExplorer（init 的别名）
   * @param config 错误报告配置
   * @returns ErrorReporter 实例
   */
  static configure(config: ErrorExplorerConfig): ErrorReporter {
    return ErrorExplorer.init(config);
  }

  /**
   * 获取当前 ErrorExplorer 实例
   * @returns ErrorReporter 实例，如果未初始化则返回 null
   */
  static getInstance(): ErrorReporter | null {
    return ErrorExplorer.instance;
  }

  /**
   * 捕获异常
   * @param error 要捕获的错误对象
   * @param context 可选的上下文信息
   * @returns Promise<void>
   */
  static captureException(error: Error, context?: Record<string, any>): Promise<void> {
    if (!ErrorExplorer.instance) {
      console.warn('ErrorExplorer: Not initialized. Call ErrorExplorer.init() first.');
      return Promise.resolve();
    }
    return ErrorExplorer.instance.captureException(error, context);
  }

  /**
   * 捕获消息
   * @param message 消息内容
   * @param level 日志级别，默认为 'info'
   * @param context 可选的上下文信息
   * @returns Promise<void>
   */
  static captureMessage(
    message: string,
    level: 'debug' | 'info' | 'warning' | 'error' = 'info',
    context?: Record<string, any>
  ): Promise<void> {
    if (!ErrorExplorer.instance) {
      console.warn('ErrorExplorer: Not initialized. Call ErrorExplorer.init() first.');
      return Promise.resolve();
    }
    return ErrorExplorer.instance.captureMessage(message, level, context);
  }

  /**
   * 添加面包屑记录
   * @param message 面包屑消息
   * @param category 可选的分类
   * @param level 可选的日志级别
   * @param data 可选的数据对象
   */
  static addBreadcrumb(
    message: string,
    category?: string,
    level?: 'debug' | 'info' | 'warning' | 'error',
    data?: Record<string, any>
  ): void {
    if (!ErrorExplorer.instance) {
      console.warn('ErrorExplorer: Not initialized. Call ErrorExplorer.init() first.');
      return;
    }
    ErrorExplorer.instance.addBreadcrumb(message, category, level, data);
  }

  /**
   * 设置用户上下文
   * @param user 用户上下文信息
   */
  static setUser(user: UserContext): void {
    if (!ErrorExplorer.instance) {
      console.warn('ErrorExplorer: Not initialized. Call ErrorExplorer.init() first.');
      return;
    }
    ErrorExplorer.instance.setUser(user);
  }

  /**
   * 设置 Express 集成
   * @param app Express 应用实例
   * @param options Express 集成选项
   */
  static setupExpress(app: any, options?: ExpressOptions): void {
    if (!ErrorExplorer.instance) {
      throw new Error('ErrorExplorer: Not initialized. Call ErrorExplorer.init() first.');
    }
    setupExpressIntegration(app, ErrorExplorer.instance, options);
  }
}

/**
 * 捕获异常（全局函数）
 * @param error 要捕获的错误对象
 * @param context 可选的上下文信息
 * @returns Promise<void>
 */
export function captureException(error: Error, context?: Record<string, any>): Promise<void> {
  return ErrorExplorer.captureException(error, context);
}

/**
 * 捕获消息（全局函数）
 * @param message 消息内容
 * @param level 日志级别，默认为 'info'
 * @param context 可选的上下文信息
 * @returns Promise<void>
 */
export function captureMessage(
  message: string,
  level: 'debug' | 'info' | 'warning' | 'error' = 'info',
  context?: Record<string, any>
): Promise<void> {
  return ErrorExplorer.captureMessage(message, level, context);
}

/**
 * 添加面包屑记录（全局函数）
 * @param message 面包屑消息
 * @param category 可选的分类
 * @param level 可选的日志级别
 * @param data 可选的数据对象
 */
export function addBreadcrumb(
  message: string,
  category?: string,
  level?: 'debug' | 'info' | 'warning' | 'error',
  data?: Record<string, any>
): void {
  return ErrorExplorer.addBreadcrumb(message, category, level, data);
}

/**
 * 设置用户上下文（全局函数）
 * @param user 用户上下文信息
 */
export function setUser(user: UserContext): void {
  return ErrorExplorer.setUser(user);
}

/**
 * 设置 Express 集成（全局函数）
 * @param app Express 应用实例
 * @param options Express 集成选项
 */
export function setupExpress(app: any, options?: ExpressOptions): void {
  return ErrorExplorer.setupExpress(app, options);
}

export {
  ErrorReporter,
  BreadcrumbManager,
  CircuitBreaker,
  OfflineQueue,
  RateLimiter,
  QuotaManager,
  RetryManager,
  SDKMonitor,
  SecurityValidator,
  BatchManager,
  CompressionService,
  createExpressErrorHandler,
  createExpressRequestLogger,
  setupExpressIntegration,
};

export type { ErrorExplorerConfig, ErrorData, UserContext, Breadcrumb, ExpressOptions };

export default ErrorExplorer;
